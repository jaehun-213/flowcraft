// 서버 쪽(Deno, Edge Function 과 같은 실행기)에서 계산: supabase/functions/_shared 의 엔진·규칙·문제 파일을 그대로 씀
import { Engine, Rules } from '../supabase/functions/_shared/core.js';
import { DAILY_DATA } from '../supabase/functions/_shared/daily-data.js';
const cases = JSON.parse(await new Response(Deno.stdin.readable).text());
const out = cases.map(c => {
  const level = c.daily ? Rules.dailyLevel(DAILY_DATA, c.daily.date, c.daily.idx) : c.level;
  const j = Rules.judge(level, c.sol);
  const chk = Rules.checkPlacement(level, c.sol);
  const sim = chk.ok ? Engine.simulate(level, chk.placed) : null;
  return JSON.stringify({ level: c.daily ? level : null, judge: j, sim, stars: Rules.stars(c.flows, c.hint) });
});
console.log(JSON.stringify(out));
