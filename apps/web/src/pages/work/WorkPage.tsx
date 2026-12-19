import { AssignedSlip, FabricCheck } from './AssignedSlip';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams, useOutletContext } from 'react-router';
import type { WorkItem } from '@tailor/contract';
import { formatDate } from '@tailor/receipts';
import type { Language } from '@tailor/rules';
import { Alert, Badge, Card, Ltr, TextField } from '@tailor/ui';
import { api, errorText, unwrap } from '../../api/client';
import { can, useMe } from '../../app/me';
import { ValuesList } from '../ValuesList';
import { PieceActions, StatusBadge } from './pieces';

type Queue = 'team' | 'mine' | 'unassigned' | 'all';

/**
 * My work (WRK-1, TSD "My work"): large cards for phone use, late work first,
 * the next step as one main button. No amounts anywhere on this page.
 */
export function WorkPage() {
  const { t } = useTranslation();
  const me = useMe();
  const [params] = useSearchParams();
  const requested = params.get('queue');
  const selected = useOutletContext<string | null>();
  const branchId = me.data?.tailorDashboard ? selected : null;
  const [queue, setQueue] = useState<Queue>(
    requested === 'mine' || requested === 'unassigned'
      ? requested
      : can(me.data, 'work.view_all', 'orders.view')
        ? 'all'
        : 'team',
  );
  const [q, setQ] = useState(params.get('q') ?? '');
  const queryClient = useQueryClient();
  const items = useQuery({
    queryKey: ['work-items', queue, q, branchId],
    gcTime: 0,
    refetchInterval: 5000,
    refetchOnWindowFocus: true,
    queryFn: async () =>
      unwrap(
        await api.GET('/work-items', {
          params: {
            query: {
              queue,
              ...(branchId ? { branchId } : {}),
              ...(q.trim() ? { q: q.trim() } : {}),
            },
          },
        }),
      ),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['work-items'] });
  const queues: Queue[] = can(me.data, 'work.view_all', 'orders.view')
    ? ['mine', 'unassigned', 'all']
    : ['team', 'mine', 'unassigned'];

  return (
    <>
      <h1 className="page-title">{t('menu.myWork')}</h1>
      <div className="tl-row work-tabs" role="tablist">
        {queues.map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={queue === name}
            className={`tl-button ${queue === name ? '' : 'tl-button--secondary'}`}
            onClick={() => setQueue(name)}
          >
            {t(`work.queues.${name}`)}
          </button>
        ))}
        <TextField
          label={t('work.search')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('orders.searchHint')}
        />
      </div>
      {items.error && <Alert kind="error">{errorText(items.error)}</Alert>}
      {items.data?.items.length === 0 && <p className="tl-muted">{t('work.empty')}</p>}
      <div className="work-cards">
        {items.data?.items.map((item) => (
          <WorkCard
            inQueue={queue === 'team' || (queue === 'unassigned' && !can(me.data, 'orders.view'))}
            key={item.id}
            item={item}
            onChanged={refresh}
          />
        ))}
      </div>
    </>
  );
}

export function WorkCard({
  inQueue,
  item,
  onChanged,
}: {
  item: WorkItem;
  inQueue?: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const language: Language = i18n.language === 'ur' ? 'ur' : 'en';
  const garment = (language === 'ur' && item.line.form.nameUr) || item.line.form.nameEn;
  const preview =
    me.data?.tailorDashboard &&
    (item.status === 'assigned' ||
      item.status === 'alteration_required' ||
      item.returnPending ||
      (!item.assigneeId && item.status === 'in_stitching'));
  const open = item.alterations.find((a) => !a.completedAt);

  return (
    <Card
      title={`${t('orders.garment')}: ${garment} · ${t('orders.pieceOf', { n: item.pieceNo, count: item.quantity })}`}
      actions={
        <div className="tl-row">
          {item.late && <Badge tone="red">{t('work.late')}</Badge>}
          <StatusBadge piece={item} />
        </div>
      }
    >
      <p>
        {can(me.data, 'orders.view') ? (
          <Link to={`/orders/${item.order.id}`}>
            <Ltr>{item.order.receiptNo}</Ltr>
          </Link>
        ) : (
          <Ltr>{item.order.receiptNo}</Ltr>
        )}{' '}
        · {item.order.customerName}
        {item.order.revision > 1 && (
          <>
            {' '}
            · {t('orders.revision')} {item.order.revision}
          </>
        )}
      </p>
      <p>
        {t('work.due')}: <Ltr>{formatDate(item.dueDate)}</Ltr>
        {item.assigneeName && (
          <>
            {' '}
            · {t('work.assignee')}: {item.assigneeName}
          </>
        )}
        {item.stitchedBy && (
          <>
            {' '}
            · {t('work.stitchedBy')}: {item.stitchedBy}
          </>
        )}
      </p>
      {!preview && (
        <>
          {item.assigneeId === me.data?.user.id &&
            can(me.data, 'work.view_assigned') &&
            ['in_stitching', 'stitched', 'in_stage', 'finalized'].includes(item.status) && (
              <AssignedSlip id={item.id} />
            )}
          <FabricCheck file={item.fabricFileId} note={item.fabricNote} />
          {open && (
            <Alert kind="info">
              <strong>{t('work.alteration')}:</strong> {open.requestText}
            </Alert>
          )}
          <ValuesList
            versionId={item.line.form.versionId}
            values={item.line.values}
            language={language}
            changed={item.line.changedKeys}
          />
          {item.line.instructions && (
            <p>
              <strong>{t('forms.instructions')}:</strong> {item.line.instructions}
            </p>
          )}
        </>
      )}
      <PieceActions
        inQueue={!!inQueue}
        piece={item}
        values={item.line.values}
        versionId={item.line.form.versionId}
        branchId={item.order.branch.id}
        showMoney={can(me.data, 'payments.view')}
        onChanged={onChanged}
      />
    </Card>
  );
}
