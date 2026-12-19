import { useId, useState, type ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { MoveAction, PieceState, PieceStatus, StageRef } from '@tailor/contract';
import { stageOf, planMove, type Language, type WorkflowSetup } from '@tailor/rules';
import { Alert, Badge, Button, Checkbox, SelectField, TextField, type BadgeTone } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { can, useMe } from '../../app/me';
import { useFormVersion } from '../ValuesList';
import { FormFields } from '../FormPreview';

/** Status colours from the TSD: each status always shows its name too. */
const TONES: Record<PieceStatus, BadgeTone> = {
  assigned: 'peach',
  in_stitching: 'peach',
  in_stage: 'peach',
  stitched: 'peach',
  awaiting_trial: 'plum',
  finalized: 'plum',
  alteration_required: 'red',
  ready_for_delivery: 'gold',
  delivered: 'gold',
  on_hold: 'beige',
  cancelled: 'beige',
};

export function StatusBadge({
  piece,
}: {
  piece: Pick<PieceState, 'status' | 'stage' | 'assigneeId' | 'returnPending'>;
}) {
  const { t, i18n } = useTranslation();
  const label = piece.returnPending
    ? t('work.returned')
    : piece.status === 'assigned' && !piece.assigneeId
      ? t('work.available')
      : piece.status === 'in_stage' && piece.stage
        ? stageName(piece.stage, t, i18n.language as Language)
        : t(`orders.pieceStatuses.${piece.status}`);
  return <Badge tone={TONES[piece.status]}>{label}</Badge>;
}

/** Built-in stages take their names from the text files; added ones carry their own. */
export function stageName(stage: StageRef, t: (key: string) => string, language: Language) {
  if (stage.builtIn) return t(`stages.${stage.key}`);
  return (language === 'ur' && stage.nameUr) || stage.nameEn || stage.key;
}

/** The shop's stages, as the rules need them to show what a move leads to. */
export function useWorkflowSetup() {
  return useQuery({
    queryKey: ['workflow-stages'],
    queryFn: async () => unwrap(await api.GET('/workflow-stages')),
    staleTime: 60_000,
    select: (list): { setup: WorkflowSetup; stages: typeof list.items } => ({
      stages: list.items,
      setup: {
        trialEnabled: list.items.find((s) => s.key === 'trial')?.enabled ?? true,
        customStages: list.items
          .filter((s) => !s.builtIn)
          .map((s) => ({ id: s.id, position: s.position!, enabled: s.enabled })),
      },
    }),
  });
}

/** The rules' state of a piece, from the API view. */
function ruleState(piece: PieceState) {
  const stageId = piece.stage && !piece.stage.builtIn ? piece.stage.id : null;
  return {
    status: piece.status,
    stageId: piece.status === 'in_stage' ? stageId : null,
    heldFrom: piece.heldFromStatus
      ? {
          status: piece.heldFromStatus,
          stageId: piece.heldFromStatus === 'in_stage' ? stageId : null,
        }
      : null,
    trialPending: piece.trialPending,
    everDelivered: piece.everDelivered,
  };
}

type Panel = 'advance' | 'hold' | 'undo' | 'alter' | 'cancel' | null;

/**
 * The actions a user may take on one piece, as listed by the API in
 * `allowed`. The main step is one large button (TSD "My work"); steps that
 * need more input open a short form.
 */
export function PieceActions({
  piece,
  values,
  versionId,
  branchId,
  showMoney,
  inQueue,
  onChanged,
}: {
  piece: PieceState;
  values: Record<string, unknown>;
  /** The line's form version, for alteration fields. */
  versionId: string;
  branchId?: string;
  /** The user sees amounts: offer the alteration charge and the kept charge. */
  showMoney: boolean;
  inQueue?: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language as Language;
  const me = useMe();
  const workflow = useWorkflowSetup();
  const [panel, setPanel] = useState<Panel>(null);
  const allowed = new Set<MoveAction>(piece.allowed);

  const move = useMutation({
    mutationFn: async (body: {
      action: 'finish' | 'advance' | 'finalize' | 'ready' | 'hold' | 'resume' | 'undo';
      stitchedBy?: string;
      stitcherId?: string;
      reason?: string;
    }) =>
      unwrap(
        await api.POST('/work-items/{id}/transitions', {
          params: { path: { id: piece.id } },
          body: { ...body, version: piece.version },
        }),
      ),
    onSuccess: async () => {
      setPanel(null);
      await onChanged();
    },
  });

  if (piece.allowed.length === 0) return null;
  const setup = workflow.data?.setup;
  const next =
    setup && allowed.has('advance') ? planMove(ruleState(piece), 'advance', setup) : null;
  const nextLabel =
    next?.ok &&
    (next.to.status === 'in_stage'
      ? stageName(
          workflow.data!.stages.find((s) => s.id === next.to.stageId)!,
          t,
          language,
        )
      : t(`orders.pieceStatuses.${next.to.status}`));
  const needsStitcher = next?.ok && next.requires.includes('stitchedBy');

  const mine = piece.assigneeId === me.data?.user.id;
  const free = !piece.assigneeId;
  const worker = mine || (free && inQueue && !can(me.data, 'work.view_all'));
  const trial = piece.status === 'awaiting_trial';
  const returned = piece.returnPending || piece.status === 'alteration_required';
  const dispatch = can(me.data, 'orders.view') && can(me.data, 'orders.submit');
  const sewing = setup && stageOf(ruleState(piece), setup) === 'stitching';
  const finish =
    mine && piece.status === 'in_stitching' && next?.ok && next.to.status === 'stitched';
  const secondary =
    needsStitcher ||
    ['assign', 'hold', 'undo', 'cancel'].some((a) => allowed.has(a as MoveAction)) ||
    (!trial && allowed.has('alter'));
  return (
    <div className="piece-actions no-print">
      {move.error && <Alert kind="error">{errorText(move.error)}</Alert>}
      <div className="tl-row">
        {needsStitcher && worker && me.data && (
          <Button
            disabled={move.isPending}
            onClick={() =>
              move.mutate({ action: 'advance', stitchedBy: me.data!.user.displayName })
            }
          >
            {t('work.accept')}
          </Button>
        )}
        {next?.ok &&
          !needsStitcher &&
          !(sewing && free && inQueue) &&
          !(sewing && !free && !mine && !dispatch && !can(me.data, 'work.assign')) && (
            <Button
              disabled={move.isPending}
              onClick={() => move.mutate({ action: finish ? 'finish' : 'advance' })}
            >
              {finish
                ? t('work.ready')
                : next.to.status === 'awaiting_trial'
                  ? t('work.toTrial')
                  : t('work.moveTo', { status: nextLabel })}
            </Button>
          )}
        {allowed.has('finalize') && (
          <Button disabled={move.isPending} onClick={() => move.mutate({ action: 'finalize' })}>
            {t(trial ? 'work.fitAccepted' : 'work.finalize')}
          </Button>
        )}
        {trial && allowed.has('alter') && (
          <Button variant="secondary" onClick={() => setPanel('alter')}>
            {t('work.alter')}
          </Button>
        )}
        {allowed.has('ready') && !piece.returnPending && (
          <Button disabled={move.isPending} onClick={() => move.mutate({ action: 'ready' })}>
            {t('work.ready')}
          </Button>
        )}
        {allowed.has('resume') && (
          <Button disabled={move.isPending} onClick={() => move.mutate({ action: 'resume' })}>
            {t('work.resume')}
          </Button>
        )}
        {worker &&
          me.data &&
          can(me.data, 'work.update_status') &&
          (piece.returnPending ||
            (sewing && free && !needsStitcher && piece.status === 'in_stitching')) && (
            <InitialAssignment piece={piece} self={me.data.user.id} onChanged={onChanged} />
          )}
        {branchId &&
          dispatch &&
          ((trial && (mine || free)) || (free && sewing && piece.status !== 'on_hold')) && (
            <InitialAssignment
              key={piece.version}
              piece={piece}
              trial={trial}
              branchId={branchId}
              onChanged={onChanged}
            />
          )}
        {returned && mine && branchId && (
          <InitialAssignment
            key={piece.version}
            piece={piece}
            forward
            branchId={branchId}
            onChanged={onChanged}
          />
        )}
      </div>
      {secondary &&
        !(
          me.data?.tailorDashboard &&
          (needsStitcher || piece.returnPending || (sewing && free))
        ) && (
          <details className="piece-options">
            <summary>{t('work.more')}</summary>
            <div className="tl-row">
              {needsStitcher && (
                <Button variant="secondary" onClick={() => setPanel('advance')}>
                  {t('work.manual')}
                </Button>
              )}
              {!trial && allowed.has('alter') && (
                <Button variant="secondary" onClick={() => setPanel('alter')}>
                  {t('work.alter')}
                </Button>
              )}
              {allowed.has('hold') && (
                <Button variant="secondary" onClick={() => setPanel('hold')}>
                  {t('work.hold')}
                </Button>
              )}
              {allowed.has('undo') && (
                <Button variant="secondary" onClick={() => setPanel('undo')}>
                  {t('work.undo')}
                </Button>
              )}
              {allowed.has('cancel') && (
                <Button variant="danger" onClick={() => setPanel('cancel')}>
                  {t('work.cancelPiece')}
                </Button>
              )}
              {allowed.has('assign') && (
                <AssignSelect piece={piece} branchId={branchId} onChanged={onChanged} />
              )}
            </div>
          </details>
        )}
      {panel === 'advance' && (
        <StitcherForm
          assigned={piece.assigneeName}
          branchId={branchId}
          busy={move.isPending}
          onSave={(stitchedBy, stitcherId) =>
            move.mutate({ action: 'advance', stitchedBy, ...(stitcherId ? { stitcherId } : {}) })
          }
          onClose={() => setPanel(null)}
        />
      )}
      {(panel === 'hold' || panel === 'undo') && (
        <ReasonForm
          label={panel === 'hold' ? t('work.hold') : t('work.undo')}
          busy={move.isPending}
          onSave={(reason) => move.mutate({ action: panel, reason })}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'alter' && (
        <AlterForm
          values={values}
          piece={piece}
          versionId={versionId}
          showMoney={showMoney}
          onDone={async () => (setPanel(null), await onChanged())}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'cancel' && (
        <CancelForm
          piece={piece}
          showMoney={showMoney}
          onDone={async () => (setPanel(null), await onChanged())}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}

function PanelBox({ children }: { children: ReactNode }) {
  return <div className="piece-panel">{children}</div>;
}

/** WRK-2: the name starts as the signed-in user's and can be changed; earlier names are suggested. */
function StitcherForm({
  assigned,
  branchId,
  busy,
  onSave,
  onClose,
}: {
  busy: boolean;
  branchId?: string;
  assigned: string | null;
  onSave: (name: string, stitcherId?: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe();
  const [name, setName] = useState(
    assigned ??
      (me.data?.kind === 'shop' && !can(me.data, 'orders.view') ? me.data.user.displayName : ''),
  );
  const listId = useId();
  const directory = useQuery({
    queryKey: ['stitchers', branchId],
    queryFn: async () =>
      unwrap(await api.GET('/stitchers', { params: { query: branchId ? { branchId } : {} } })),
  });
  const names = useQuery({
    queryKey: ['stitchers', branchId, name],
    enabled: !!name.trim(),
    queryFn: async () =>
      unwrap(
        await api.GET('/stitchers', {
          params: { query: { ...(branchId ? { branchId } : {}), q: name } },
        }),
      ),
  });
  const tailors = directory.data?.candidates ?? [];
  const [selected, setSelected] = useState('');
  return (
    <PanelBox>
      {directory.error && <Alert kind="error">{errorText(directory.error)}</Alert>}
      {can(me.data, 'orders.view') && (
        <>
          <SelectField
            label={t('work.chooseTailor')}
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setName(tailors.find((x) => x.id === e.target.value)?.name ?? '');
            }}
            options={[
              { value: '', label: t('work.manualName') },
              ...tailors.map((n) => ({ value: n.id, label: n.name })),
            ]}
          />
          <p>{t('work.stitcherHint')}</p>
        </>
      )}
      <TextField
        label={t('work.stitchedBy')}
        value={name}
        list={listId}
        onChange={(e) => {
          setSelected('');
          setName(e.target.value);
        }}
        autoFocus
      />
      <datalist id={listId}>
        {(name.trim() ? names.data : directory.data)?.items.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div className="tl-row">
        <Button
          disabled={!name.trim() || busy}
          onClick={() => onSave(name.trim(), selected || undefined)}
        >
          {t('work.start')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </PanelBox>
  );
}

export function ReasonForm({
  label,
  busy,
  onSave,
  onClose,
}: {
  label: string;
  busy: boolean;
  onSave: (reason: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  return (
    <PanelBox>
      <TextField
        label={t('payments.reason')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        autoFocus
      />
      <div className="tl-row">
        <Button disabled={reason.trim().length < 3 || busy} onClick={() => onSave(reason.trim())}>
          {label}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </PanelBox>
  );
}

function InitialAssignment({
  piece,
  branchId,
  self,
  trial,
  forward,
  onChanged,
}: {
  piece: PieceState;
  branchId?: string;
  self?: string;
  trial?: boolean;
  forward?: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const people = useQuery({
    queryKey: ['stitchers', branchId],
    enabled: open && !!branchId,
    queryFn: async () =>
      unwrap(await api.GET('/stitchers', { params: { query: branchId ? { branchId } : {} } })),
  });
  const choices = (trial ? people.data?.handlers : people.data?.candidates)?.filter(
    (u) => !forward || u.id !== piece.assigneeId,
  );
  const label = t(trial ? 'work.handler' : forward ? 'work.forward' : 'work.route');
  const assign = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/work-items/{id}/assign', {
          params: { path: { id: piece.id } },
          body: {
            version: piece.version,
            assigneeId: target === 'queue' ? null : (self ?? target),
          },
        }),
      ),
    onSuccess: onChanged,
  });
  return (
    <>
      {!open && (
        <Button
          variant="secondary"
          disabled={assign.isPending}
          onClick={() => (self ? assign.mutate() : setOpen(true))}
        >
          {self ? t('work.accept') : label}
        </Button>
      )}
      {open && (
        <PanelBox>
          <SelectField
            label={label}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            options={[
              { value: '', label: t('work.unassigned') },
              ...(forward ? [{ value: 'queue', label: t('work.release') }] : []),
              ...(choices ?? []).map((u) => ({ value: u.id, label: u.name })),
            ]}
          />
          {!forward && choices?.length === 0 && (
            <p>{t(trial ? 'work.noHandlers' : 'work.noTailors')}</p>
          )}
          {people.error && <Alert kind="error">{errorText(people.error)}</Alert>}
          <div className="tl-row">
            <Button disabled={!target || assign.isPending} onClick={() => assign.mutate()}>
              {t('common.save')}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </PanelBox>
      )}
      {assign.error && <Alert kind="error">{errorText(assign.error)}</Alert>}
    </>
  );
}

/** WRK-4: give the piece's stage to someone else, or back to the queue. */
function AssignSelect({
  piece,
  branchId,
  onChanged,
}: {
  piece: PieceState;
  branchId?: string;
  onChanged: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const people = useQuery({
    queryKey: ['assignees', branchId],
    queryFn: async () =>
      unwrap(await api.GET('/assignees', { params: { query: branchId ? { branchId } : {} } })),
    staleTime: 60_000,
  });
  const assign = useMutation({
    mutationFn: async (assigneeId: string | null) =>
      unwrap(
        await api.POST('/work-items/{id}/assign', {
          params: { path: { id: piece.id } },
          body: { version: piece.version, assigneeId },
        }),
      ),
    onSuccess: onChanged,
  });
  return (
    <>
      <SelectField
        label={t('work.assignee')}
        value={piece.assigneeId ?? ''}
        disabled={assign.isPending}
        onChange={(e) => assign.mutate(e.target.value || null)}
        options={[
          { value: '', label: t('work.unassigned') },
          ...(people.data?.users ?? []).map((u) => ({ value: u.id, label: u.name })),
        ]}
      />
      {assign.error && <Alert kind="error">{errorText(assign.error)}</Alert>}
    </>
  );
}

/**
 * WRK-5: request text, changed values, a new date, an optional new trial and,
 * for users who see amounts, a charge.
 */
function AlterForm({
  piece,
  values,
  versionId,
  showMoney,
  onDone,
  onClose,
}: {
  piece: PieceState;
  values: Record<string, unknown>;
  versionId: string;
  showMoney: boolean;
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const settings = useQuery({
    queryKey: ['settings', 'shop'],
    queryFn: async () => unwrap(await api.GET('/settings/shop')),
  });
  const definition = useFormVersion(versionId).data;
  const [requestText, setRequestText] = useState('');
  const [dueDate, setDueDate] = useState(piece.dueDate ?? '');
  const [trialDate, setTrialDate] = useState('');
  const [charge, setCharge] = useState('');
  const [changes, setChanges] = useState<Record<string, unknown>>({});
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/work-items/{id}/alterations', {
          params: { path: { id: piece.id } },
          body: {
            version: piece.version,
            requestText: requestText.trim() || t('work.resized'),
            dueDate,
            trialDate: trialDate || null,
            changes: Object.fromEntries(
              Object.entries(changes).filter(([, v]) => v !== '' && v !== undefined),
            ) as never,
            ...(charge ? { charge } : {}),
          },
        }),
      ),
    onSuccess: onDone,
  });
  const unit = settings.data?.unit === 'cm' ? 'cm' : 'inch';
  return (
    <PanelBox>
      <h3>{t('work.alter')}</h3>
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
      <TextField
        label={t('work.request')}
        value={requestText}
        onChange={(e) => setRequestText(e.target.value)}
        autoFocus
      />
      <div className="tl-grid">
        <TextField
          label={t('work.newDate')}
          type="date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
        />
        <TextField
          label={t('work.newTrial')}
          hint={t('work.newTrialHint')}
          type="date"
          value={trialDate}
          onChange={(e) => setTrialDate(e.target.value)}
        />
        {showMoney && (
          <TextField
            label={t('work.charge')}
            value={charge}
            inputMode="decimal"
            dir="ltr"
            onChange={(e) => setCharge(e.target.value)}
          />
        )}
      </div>
      <p className="tl-muted">{t('work.changesHelp')}</p>
      {definition && (
        <FormFields
          definition={definition}
          language={i18n.language as Language}
          unit={unit}
          values={{ ...values, ...changes }}
          onChange={(key, value) => setChanges((c) => ({ ...c, [key]: value }))}
        />
      )}
      <div className="tl-row">
        <Button
          disabled={
            (requestText.trim().length < 3 &&
              (!!requestText.trim() ||
                !Object.values(changes).some((v) => v !== '' && v !== undefined))) ||
            !dueDate ||
            save.isPending
          }
          onClick={() => save.mutate()}
        >
          {t('work.sendBack')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </PanelBox>
  );
}

/** CAN-1 to CAN-3: reason, fabric returned and, once work has started, the part kept. */
function CancelForm({
  piece,
  showMoney,
  onDone,
  onClose,
}: {
  piece: PieceState;
  showMoney: boolean;
  onDone: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [fabricReturned, setFabricReturned] = useState(false);
  const [keptCharge, setKeptCharge] = useState('');
  const started = (piece.heldFromStatus ?? piece.status) !== 'assigned';
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST('/work-items/{id}/cancel', {
          params: { path: { id: piece.id } },
          body: {
            version: piece.version,
            reason,
            fabricReturned,
            ...(keptCharge ? { keptCharge } : {}),
          },
        }),
      ),
    onSuccess: onDone,
  });
  return (
    <PanelBox>
      <h3>{t('work.cancelPiece')}</h3>
      <p className="tl-muted">{started ? t('work.cancelStarted') : t('work.cancelNotStarted')}</p>
      {save.error && <Alert kind="error">{errorText(save.error)}</Alert>}
      <TextField
        label={t('payments.reason')}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      <Checkbox
        label={t('work.fabricReturned')}
        checked={fabricReturned}
        onChange={(e) => setFabricReturned(e.target.checked)}
      />
      {showMoney && (
        <TextField
          label={t('work.keptCharge')}
          value={keptCharge}
          inputMode="decimal"
          dir="ltr"
          onChange={(e) => setKeptCharge(e.target.value)}
        />
      )}
      <div className="tl-row">
        <Button
          variant="danger"
          disabled={reason.trim().length < 3 || (started && !keptCharge) || save.isPending}
          onClick={() => save.mutate()}
        >
          {t('work.cancelPiece')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
    </PanelBox>
  );
}
