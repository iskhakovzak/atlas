'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { maxVatEstimateAmount, type VatComponent, type VatScenarioView } from '@/lib/market/vat-scenario';
import { Alert, Amount, Fact, Status, dateTime, money } from './accounting-shared';

const endpoint = '/api/finance/tax-scenario';
type ComponentDraft = { enabled: boolean; amount: string; rate: string; includesVat: boolean };
type Editor = { view: VatScenarioView; own: ComponentDraft; taxAgent: ComponentDraft; rationale: string };

function componentDraft(value?: VatComponent | null): ComponentDraft {
  return value
    ? { enabled: true, amount: String(value.amountUzs), rate: String(value.rateBps / 100), includesVat: value.amountIncludesVat }
    : { enabled: false, amount: '', rate: '', includesVat: true };
}

function editorFor(view: VatScenarioView): Editor {
  const input = view.scenario?.calculation.input;
  return { view, own: componentDraft(input?.own), taxAgent: componentDraft(input?.taxAgent), rationale: input?.rationale ?? '' };
}

function readComponent(draft: ComponentDraft): VatComponent | null {
  if (!draft.enabled) return null;
  const amount = draft.amount.replace(/\s/g, '');
  const rate = draft.rate.trim().replace(',', '.');
  const amountUzs = Number(amount);
  const rateBps = Math.round(Number(rate) * 100);
  if (!/^\d+$/.test(amount) || !Number.isSafeInteger(amountUzs) || amountUzs > maxVatEstimateAmount ||
      !/^\d{1,3}(\.\d{1,2})?$/.test(rate) || rateBps > 10_000) {
    throw Error('Укажите сумму в целых сумах и ставку от 0 до 100 % с точностью до двух знаков.');
  }
  return { amountUzs, rateBps, amountIncludesVat: draft.includesVat };
}

async function requestScenario(url: string, init?: RequestInit): Promise<Editor> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
  const data = await response.json().catch(() => ({})) as VatScenarioView & { error?: string };
  if (!response.ok) throw Error(data.error ?? 'Не удалось загрузить расчёт НДС.');
  return editorFor(data);
}

function VatInputs({ title, draft, change }: { title: string; draft: ComponentDraft; change: (value: ComponentDraft) => void }) {
  return <fieldset className="acc-block">
    <legend>{title}</legend>
    <label className="check-line">
      <input type="checkbox" checked={draft.enabled} onChange={event => change({ ...draft, enabled: event.target.checked })} />
      Ввести параметры расчёта
    </label>
    {draft.enabled && <div className="accounting-grid">
      <label className="field"><span>Сумма для расчёта, сум</span><input required inputMode="numeric" value={draft.amount} onChange={event => change({ ...draft, amount: event.target.value })} /></label>
      <label className="field"><span>Ставка НДС, %</span><input required inputMode="decimal" value={draft.rate} onChange={event => change({ ...draft, rate: event.target.value })} /></label>
      <label className="field"><span>Введённая сумма</span>
        <select value={draft.includesVat ? 'gross' : 'net'} onChange={event => change({ ...draft, includesVat: event.target.value === 'gross' })}>
          <option value="gross">Включает НДС</option><option value="net">Без НДС</option>
        </select>
      </label>
    </div>}
  </fieldset>;
}

export function AccountingVat({ month, canWrite }: { month: string; canWrite: boolean }) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const url = endpoint + '?month=' + encodeURIComponent(month);

  useEffect(() => {
    const abort = new AbortController();
    void requestScenario(url, { signal: abort.signal }).then(setEditor, failure => {
      if (!abort.signal.aborted) setError((failure as Error).message);
    });
    return () => abort.abort();
  }, [url]);

  async function load(revision?: number) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setEditor(await requestScenario(revision === undefined ? url : url + '&revision=' + revision));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const input = { own: readComponent(editor.own), taxAgent: readComponent(editor.taxAgent), rationale: editor.rationale.trim() };
      if (input.rationale.length < 8) throw Error('Укажите основание расчёта или причину, по которой он пока невозможен.');
      const next = await requestScenario(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month, expectedRevision: editor.view.latestRevision, input }),
      });
      setEditor(next);
      setMessage(`Версия ${next.view.latestRevision} сохранена.`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const { view } = editor ?? {};
  const scenario = view?.scenario;
  const facts = view?.quoteFacts;
  const canEdit = canWrite && view && !view.locked && (!scenario || scenario.revision === view.latestRevision);
  const change = (patch: Partial<Pick<Editor, 'own' | 'taxAgent' | 'rationale'>>) =>
    setEditor(current => current && { ...current, ...patch });

  return <section className="acc-block" aria-label="Сценарий НДС" aria-busy={busy}>
    <div className="acc-block-head"><h4>Сценарий НДС за {month}</h4>{view?.locked && <span className="acc-badge">Период закрыт</span>}</div>
    <p className="micro">Рабочий расчёт для бухгалтера. Отдельно укажите подтверждённые условия для Atlas и для расчётов за нерезидента. Сохранение создаёт версию расчёта без списаний и проводок.</p>
    {error && <Alert>{error}</Alert>}
    {message && <Status>{message}</Status>}
    {!view && (error
      ? <button type="button" className="btn secondary acc-compact" disabled={busy} onClick={() => void load()}>Повторить загрузку</button>
      : <Status>Загружаем сценарий НДС…</Status>)}
    {facts && <>
      <dl className="acc-facts">
        <Fact label="Вознаграждение по исходным сметам"><Amount value={facts.quotedOwnFees} /></Fact>
        <Fact label="Таможенные авансы по этим заказам"><Amount value={facts.customsAdvances} /></Fact>
        <Fact label="Сверенные сметы среди заказов с отметкой об оплате">{facts.matchedQuotes} из {facts.paidMarks}</Fact>
      </dl>
      <p className="micro">
        Суммы по сметам приведены для сверки. Подтвердите налоговую базу по документам и учтите последующие изменения.
        {(facts.matchedQuotes < facts.paidMarks || facts.possiblyIncomplete) && ' Часть данных недоступна для сверки.'}
      </p>
    </>}
    {scenario && <div className="acc-block">
      <div className="acc-block-head"><h5>Сохранённая версия {scenario.revision}</h5><span className="micro">{dateTime(scenario.createdAt)}</span></div>
      <dl className="acc-facts">
        <Fact label="НДС Atlas">{scenario.calculation.own ? <Amount value={scenario.calculation.own.vat} /> : 'Условия требуют уточнения'}</Fact>
        <Fact label="НДС налогового агента">{scenario.calculation.taxAgent ? <Amount value={scenario.calculation.taxAgent.vat} /> : 'Условия требуют уточнения'}</Fact>
      </dl>
      {([['Atlas', scenario.calculation.input.own], ['Налоговый агент', scenario.calculation.input.taxAgent]] as const).map(([label, value]) =>
        value && <p key={label} className="micro">{label} · {money(value.amountUzs)} {value.amountIncludesVat ? 'с НДС' : 'без НДС'} · ставка {value.rateBps / 100} %</p>
      )}
      <p className="micro">{scenario.calculation.input.rationale}</p>
      <p className="micro">При сохранении сверено смет {scenario.calculation.quoteFacts.matchedQuotes} из {scenario.calculation.quoteFacts.paidMarks} на {money(scenario.calculation.quoteFacts.quotedOwnFees)} вознаграждения.</p>
      {view && view.latestRevision > 1 && <div className="acc-dialog-actions" role="group" aria-label="Версии расчёта">
        <button type="button" className="btn secondary acc-compact" disabled={busy || scenario.revision <= 1} onClick={() => void load(scenario.revision - 1)}>Предыдущая версия</button>
        <button type="button" className="btn secondary acc-compact" disabled={busy || scenario.revision === view.latestRevision} onClick={() => void load()}>Последняя версия</button>
      </div>}
    </div>}
    {editor && canEdit && <form onSubmit={save}>
      <VatInputs title="Собственный НДС Atlas" draft={editor.own} change={own => change({ own })} />
      {facts && facts.matchedQuotes > 0 && !facts.possiblyIncomplete && facts.matchedQuotes === facts.paidMarks && <button type="button" className="btn secondary acc-compact" onClick={() => change({ own: { ...editor.own, enabled: true, amount: String(facts.quotedOwnFees) } })}>Подставить вознаграждение из смет</button>}
      <VatInputs title="НДС за нерезидента" draft={editor.taxAgent} change={taxAgent => change({ taxAgent })} />
      <label className="field"><span>Основание расчёта</span>
        <textarea rows={3} required minLength={8} maxLength={500} value={editor.rationale} onChange={event => change({ rationale: event.target.value })} />
      </label>
      <div className="acc-dialog-actions">
        <button type="submit" className="btn primary" disabled={busy}>Сохранить сценарий</button>
        {error && <button type="button" className="btn secondary" disabled={busy} onClick={() => void load()}>Загрузить последнюю версию</button>}
      </div>
    </form>}
  </section>;
}
