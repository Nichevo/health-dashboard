import { useApp } from '../../state';
import { addDays, todayIso } from '../../data/dates';
import { bedtimeSleep, suppHeadline, supplements } from '../../calc/food';
import { Tile } from '../../ui/Tile';
import { shortDate, signed } from '../../ui/format';
import { Card } from './common';
import { pct } from './foodCommon';

const PER_WEEK: Record<string, number> = { daily: 7, 'every 3': 7 / 3, monthly: 0.5 };

export function SupplementsTopic() {
  const { model } = useApp();
  if (!model) return <div class="card muted">Your sheet hasn't loaded yet.</div>;
  const s = model.settings;
  const columns = model.cols.supplements.map((c) => c.name);
  if (!columns.length) return <div class="card muted">No supplement columns found. The app looks for columns under the "{s.supplementGroup}" label in row 1 of the Tracking tab.</div>;
  const today = todayIso();
  const { end, rows, weekStarts } = supplements(model.days, columns, model.food.plan);
  if (!end) return <div class="card muted">No supplements marked yet.</div>;
  const head = suppHeadline(rows, model.days, end);
  const bed = bedtimeSleep(rows, model.days, model.oura.byDate, addDays(today, -180));
  const shown = rows.filter((r) => r.plan || r.taken90 > 0);
  const level = (r: (typeof rows)[number], n: number) => {
    if (!n) return '';
    const want = PER_WEEK[r.plan?.frequency.trim().toLowerCase() ?? ''] ?? 1;
    const f = n / want;
    return f >= 0.9 ? 'l4' : f >= 0.6 ? 'l3' : f >= 0.3 ? 'l2' : 'l1';
  };

  return (
    <>
      <a class="banner between" href="#/supplements" style={{ color: 'inherit' }}>
        <span><b>My supplements:</b> what you take, usual amounts, and what each one does.</span>
        <span aria-hidden="true">›</span>
      </a>
      <div class="tiles wide">
        <Tile label="Daily items, last 30 days" value={pct(head.daily)} sub="of planned doses" subClass={head.daily != null && head.daily >= 0.8 ? 'good' : ''} />
        <Tile label="Every-3-day items" value={pct(head.every3)} sub="of planned doses" />
        <Tile label="Days with any" value={`${head.any30} of 30`} sub={`latest ${shortDate(end)}`} />
        <Tile label="Not on plan" value={`${head.notOnPlan.length}`} sub={head.notOnPlan.join(', ') || 'Everything taken is on the plan'} />
      </div>

      {!model.food.plan.length && <div class="card muted">No plan found on the {s.tabs.plan} tab (a table with a "Supplement" column), so targets can't be shown.</div>}

      <Card title="Week by week, against the plan" note={`Last 10 weeks to ${shortDate(end)}. Darker is closer to plan (7 a week for Daily, about 2 for Every 3, about 1 every 2 weeks for Monthly). Numbers are days taken.`}>
        <div class="table-wrap">
          <div class="heat supp" role="table" aria-label="Supplements taken each week">
            <span />{weekStarts.map((w) => <span class="h" key={w}>{shortDate(w).split(' ')[0]}</span>)}
            {shown.map((r) => [
              <span class="name" key={r.name} title={r.name}>{r.name}</span>,
              ...r.weeks.map((n, i) => <span key={`${r.name}${i}`}><span class={`c ${level(r, n)}`}>{n || ''}</span></span>),
            ])}
          </div>
        </div>
      </Card>

      <Card title="Each supplement vs the plan" note="Windows end on the latest day with anything marked. Days with nothing marked count as not taken, so trips pull the numbers down.">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Item</th><th class="opt">Plan</th><th class="opt">Timing</th><th class="num">30 d</th><th class="num">90 d</th><th class="num">Planned 90</th><th class="num">%</th><th class="opt">Last</th><th class="opt">Main benefit</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td><td class="opt">{r.plan?.frequency ?? <span class="muted">Not on plan</span>}</td><td class="opt muted">{r.plan?.timing ?? ''}</td>
                  <td class="num">{r.taken30}</td><td class="num">{r.taken90}</td><td class="num">{r.planned90 ?? '–'}</td>
                  <td class={`num ${r.pct90 != null && r.pct90 < 0.5 ? 'bad' : ''}`}>{pct(r.pct90)}</td>
                  <td class="opt">{r.last ? shortDate(r.last) : '–'}</td><td class="opt muted small">{r.plan?.benefit ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {bed.length > 0 && (
        <Card title="Bedtime supplements and that night's sleep" note="Last 6 months. Nights taken against other nights with anything marked; shows once both sides have 3+ nights.">
          <div class="table-wrap">
            <table class="data">
              <thead><tr><th>Taken at bed</th><th class="num">Sleep score</th><th class="num">Awake (min)</th><th class="num">Nights</th></tr></thead>
              <tbody>{bed.map((b) => <tr key={b.name}><td>{b.name}</td><td class={`num ${b.sleep == null ? '' : b.sleep > 0 ? 'good' : b.sleep < 0 ? 'bad' : ''}`}>{signed(b.sleep, 1)}</td><td class={`num ${b.awake == null ? '' : b.awake < 0 ? 'good' : b.awake > 0 ? 'bad' : ''}`}>{signed(b.awake, 0)}</td><td class="num">{b.nights[0]} vs {b.nights[1]}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      <p class="small muted" style={{ margin: 0 }}>To check one properly, start a test on the Tests tab with the supplement as the test day and sleep as the outcome.</p>
    </>
  );
}
