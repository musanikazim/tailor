import { Injectable, Logger } from '@nestjs/common';
import { generateSecret, generateURI, verify as verifyCode } from 'otplib';
import type { SignInRequest, SignInStep } from '@tailor/contract';
import {
  checkNewPassword,
  CLEARED_LOCKOUT,
  DEFAULT_LOCKOUT_POLICY,
  isLocked,
  readShopSettings,
  recordFailedAttempt,
  type LockoutPolicy,
} from '@tailor/rules';
import { AuditService } from '../audit/audit.service.js';
import { CryptoService } from '../common/crypto.service.js';
import { AppError } from '../common/errors.js';
import { accountIdFor } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { OidcService } from './oidc.service.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './passwords.js';

/** Sign-in progress between steps, kept in Redis until the sign-in ends. */
interface SignInProgress {
  kind: 'shop' | 'platform';
  shopId?: string;
  userId: string;
  stage: 'change_password' | 'two_step' | 'two_step_setup';
  /** Encrypted authenticator secret offered during setup, not yet confirmed. */
  pendingSecret?: string;
  codeAttempts: number;
}

const PROGRESS_SECONDS = 10 * 60;
const MAX_CODE_ATTEMPTS = 5;

/** Fields of a user or platform admin that sign-in needs. */
interface Account {
  id: string;
  username: string;
  passwordHash: string;
  mustChangePassword: boolean;
  status: 'active' | 'blocked';
  failedAttempts: number;
  lockedUntil: Date | null;
  twoStepSecret?: string | null;
  twoStepEnabled?: boolean;
}

/**
 * The steps behind the sign-in page (ACC-1 to ACC-4).
 *
 *   sign-in  -> shop code, username, password, lockout
 *   password -> forced change after a temporary password
 *   two-step -> authenticator code, or first-time setup when the shop requires it
 *
 * Each step answers with what comes next. The last step marks the provider's
 * interaction as signed in and returns the address that completes the flow.
 */
@Injectable()
export class SignInService {
  private readonly logger = new Logger('SignIn');

  constructor(
    private readonly db: DatabaseService,
    private readonly oidc: OidcService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async signIn(uid: string, request: SignInRequest): Promise<SignInStep> {
    await this.requireInteraction(uid);
    const username = request.username.toLowerCase();

    if (request.shopCode === undefined) {
      return this.signInPlatformAdmin(uid, username, request.password);
    }

    const shop = await this.db.findShopForSignIn(request.shopCode);
    if (!shop) {
      await verifyAgainstDummy(request.password);
      throw new AppError('SIGN_IN_FAILED');
    }

    // The failed-attempt count must be saved even though sign-in fails, so
    // the transaction returns the outcome and the error is raised after it commits.
    const outcome = await this.db.inShop(shop.id, async (tx) => {
      const shopRow = await tx.shop.findUniqueOrThrow({
        where: { id: shop.id },
        select: { settings: true },
      });
      const settings = readShopSettings(shopRow.settings);
      const user = await tx.user.findUnique({
        where: { shopId_username: { shopId: shop.id, username } },
      });

      const checked = await this.checkPassword(user, request.password, settings.lockout, (data) =>
        tx.user.update({ where: { id: user!.id }, data }),
      );
      if (checked instanceof AppError) return checked;

      // ACC-12: a blocked shop cannot sign in. Checked after the password so
      // the answer does not tell strangers anything.
      if (shop.status !== 'active') return new AppError('SHOP_BLOCKED');

      const progress: SignInProgress = {
        kind: 'shop',
        shopId: shop.id,
        userId: checked.id,
        stage: 'change_password',
        codeAttempts: 0,
      };
      return this.nextStep(uid, progress, checked, settings.twoStepRequired);
    });

    if (outcome instanceof AppError) throw outcome;
    return outcome;
  }

  private async signInPlatformAdmin(
    uid: string,
    username: string,
    password: string,
  ): Promise<SignInStep> {
    const admin = await this.db.platform.platformAdmin.findUnique({ where: { username } });
    const account = await this.checkPassword(admin, password, DEFAULT_LOCKOUT_POLICY, (data) =>
      this.db.platform.platformAdmin.update({ where: { id: admin!.id }, data }),
    );
    if (account instanceof AppError) throw account;
    const progress: SignInProgress = {
      kind: 'platform',
      userId: account.id,
      stage: 'change_password',
      codeAttempts: 0,
    };
    return this.nextStep(uid, progress, account, false);
  }

  /**
   * Checks the password and applies the lockout (ACC-2). Every failure gives
   * the same answer, whether the shop, the user or the password was wrong.
   * Returns the error instead of throwing it, so the caller can commit the
   * new failed-attempt count first.
   */
  private async checkPassword<T extends Account>(
    account: T | null,
    password: string,
    policy: LockoutPolicy,
    save: (data: { failedAttempts: number; lockedUntil: Date | null }) => Promise<unknown>,
  ): Promise<T | AppError> {
    if (!account) {
      await verifyAgainstDummy(password);
      return new AppError('SIGN_IN_FAILED');
    }

    const now = new Date();
    if (isLocked(account, now)) return new AppError('ACCOUNT_LOCKED');

    const valid = await verifyPassword(account.passwordHash, password);
    if (!valid) {
      await save(recordFailedAttempt(account, policy, now));
      return new AppError('SIGN_IN_FAILED');
    }
    if (account.status !== 'active') return new AppError('SIGN_IN_FAILED');

    if (account.failedAttempts > 0 || account.lockedUntil) await save(CLEARED_LOCKOUT);
    return account;
  }

  /** Step 2: a new password after a temporary one (ACC-3). */
  async changePassword(uid: string, newPassword: string): Promise<SignInStep> {
    await this.requireInteraction(uid);
    const progress = await this.loadProgress(uid, ['change_password']);

    return this.withAccount(progress, async (account, update, twoStepRequired) => {
      const problems = checkNewPassword(newPassword, { username: account.username });
      if (await verifyPassword(account.passwordHash, newPassword)) problems.push('SAME_AS_CURRENT');
      if (problems.length > 0) {
        throw AppError.validation(problems.map((p) => ({ field: 'newPassword', message: p })));
      }

      const passwordHash = await hashPassword(newPassword);
      const updated = await update({
        passwordHash,
        mustChangePassword: false,
        version: { increment: 1 },
      });
      if (progress.kind === 'shop') {
        await this.audit.record({
          userId: account.id,
          action: 'user.password_changed',
          record: 'user',
          recordId: account.id,
        });
      }
      return this.nextStep(uid, progress, updated, twoStepRequired);
    });
  }

  /** Step 3: the authenticator code, or confirming a new authenticator (ACC-4). */
  async twoStep(uid: string, code: string): Promise<SignInStep> {
    await this.requireInteraction(uid);
    const progress = await this.loadProgress(uid, ['two_step', 'two_step_setup']);

    return this.withAccount(progress, async (account, update) => {
      const encrypted =
        progress.stage === 'two_step_setup' ? progress.pendingSecret : account.twoStepSecret;
      if (!encrypted) throw new AppError('SIGN_IN_EXPIRED');

      const result = await verifyCode({
        secret: this.crypto.decrypt(encrypted),
        token: code,
        epochTolerance: 30,
      });
      if (!result.valid) {
        progress.codeAttempts += 1;
        if (progress.codeAttempts >= MAX_CODE_ATTEMPTS) {
          await this.oidc.store.del(progressKey(uid));
          throw new AppError('SIGN_IN_EXPIRED');
        }
        await this.saveProgress(uid, progress);
        throw new AppError('TWO_STEP_FAILED');
      }

      if (progress.stage === 'two_step_setup') {
        await update({ twoStepSecret: encrypted, twoStepEnabled: true, version: { increment: 1 } });
        await this.audit.record({
          userId: account.id,
          action: 'user.two_step_enabled',
          record: 'user',
          recordId: account.id,
        });
      }
      return this.finish(uid, progress);
    });
  }

  /** Decides what the user must do next, or completes the sign-in. */
  private async nextStep(
    uid: string,
    progress: SignInProgress,
    account: Account,
    twoStepRequired: boolean,
  ): Promise<SignInStep> {
    if (account.mustChangePassword) {
      await this.saveProgress(uid, { ...progress, stage: 'change_password' });
      return { next: 'change_password' };
    }

    if (account.twoStepEnabled && account.twoStepSecret) {
      await this.saveProgress(uid, { ...progress, stage: 'two_step' });
      return { next: 'two_step' };
    }

    if (twoStepRequired) {
      const secret = generateSecret();
      await this.saveProgress(uid, {
        ...progress,
        stage: 'two_step_setup',
        pendingSecret: this.crypto.encrypt(secret),
      });
      return {
        next: 'two_step_setup',
        twoStepSetup: {
          secret,
          otpauthUrl: generateURI({ issuer: 'Fintizan Tailor', label: account.username, secret }),
        },
      };
    }

    return this.finish(uid, progress);
  }

  /** Marks the interaction as signed in and returns where the browser goes next. */
  private async finish(uid: string, progress: SignInProgress): Promise<SignInStep> {
    const interaction = await this.requireInteraction(uid);
    const accountId =
      progress.kind === 'shop'
        ? accountIdFor({ kind: 'shop', shopId: progress.shopId!, userId: progress.userId })
        : accountIdFor({ kind: 'platform', adminId: progress.userId });

    interaction.result = { login: { accountId } };
    await interaction.save(interaction.exp - Math.floor(Date.now() / 1000));
    await this.oidc.store.del(progressKey(uid));

    if (progress.kind === 'shop') {
      await this.db.inShop(progress.shopId!, () =>
        this.audit.record({
          userId: progress.userId,
          action: 'user.signed_in',
          record: 'user',
          recordId: progress.userId,
        }),
      );
    }
    return { next: 'done', redirectTo: interaction.returnTo };
  }

  /**
   * Loads the account for the current step and hands over an update function
   * for the right table, so each step is written once for both kinds of user.
   */
  private async withAccount<T>(
    progress: SignInProgress,
    work: (
      account: Account,
      update: (data: Record<string, unknown>) => Promise<Account>,
      twoStepRequired: boolean,
    ) => Promise<T>,
  ): Promise<T> {
    if (progress.kind === 'platform') {
      const admin = await this.db.platform.platformAdmin.findUniqueOrThrow({
        where: { id: progress.userId },
      });
      return work(
        admin,
        (data) => this.db.platform.platformAdmin.update({ where: { id: admin.id }, data }),
        false,
      );
    }

    return this.db.inShop(progress.shopId!, async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: progress.userId } });
      const shop = await tx.shop.findUniqueOrThrow({
        where: { id: progress.shopId! },
        select: { settings: true },
      });
      return work(
        user,
        (data) => tx.user.update({ where: { id: user.id }, data }),
        readShopSettings(shop.settings).twoStepRequired,
      );
    });
  }

  private async requireInteraction(uid: string) {
    const interaction = await this.oidc.provider.Interaction.find(uid);
    if (!interaction) throw new AppError('SIGN_IN_EXPIRED');
    return interaction;
  }

  private async loadProgress(
    uid: string,
    stages: SignInProgress['stage'][],
  ): Promise<SignInProgress> {
    const raw = await this.oidc.store.get(progressKey(uid));
    const progress = raw ? (JSON.parse(raw) as SignInProgress) : null;
    if (!progress || !stages.includes(progress.stage)) throw new AppError('SIGN_IN_EXPIRED');
    return progress;
  }

  private async saveProgress(uid: string, progress: SignInProgress): Promise<void> {
    await this.oidc.store.set(progressKey(uid), JSON.stringify(progress), 'EX', PROGRESS_SECONDS);
  }

  /** Ends the session behind the refresh cookie. */
  async signOut(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    try {
      await this.oidc.revokeByRefreshToken(refreshToken);
    } catch (error) {
      this.logger.warn(`Sign-out could not revoke the session: ${(error as Error).message}`);
    }
  }
}

function progressKey(uid: string): string {
  return `signin:${uid}`;
}
