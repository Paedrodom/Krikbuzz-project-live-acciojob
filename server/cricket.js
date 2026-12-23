// Pure cricket rules. No database or network here, so it is easy to test.
const BATTERS = ['Arjun','Vikram','Sameer','Rohan','Kabir','Dev','Ishan','Nikhil','Aman','Farhan','Tejas'];
const BOWLERS = ['Harpreet','Imran','Joseph','Suresh','Manav'];
const OUTCOMES = [0,0,0,0,0,0,1,1,1,1,1,1,1,2,2,3,4,4,4,6,6,'W','Wd'];

export const bucketOf = runs => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

export function points(guess, runs) {
  const order = ['0-5', '6-10', '11+'];
  const gap = Math.abs(order.indexOf(guess) - order.indexOf(bucketOf(runs)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}

export const isInningsOver = b =>
  b.wickets >= 10 || b.legal >= 120 || (b.target && b.total >= b.target);

export function nextBall(prev, random = Math.random) {
  const fresh = !prev || isInningsOver(prev);
  const game = !prev ? 1 : fresh && prev.innings === 2 ? prev.game + 1 : prev.game;
  const innings = !prev ? 1 : fresh ? (prev.innings === 1 ? 2 : 1) : prev.innings;
  const s = fresh
    ? { total: 0, wickets: 0, legal: 0, striker: BATTERS[0], partner: BATTERS[1] }
    : { ...prev };

  const over = Math.floor(s.legal / 6) + 1;
  const bowler = BOWLERS[(over - 1) % BOWLERS.length];
  const result = OUTCOMES[Math.floor(random() * OUTCOMES.length)];
  const wide = result === 'Wd', wicket = result === 'W';
  const runs = wide ? 1 : wicket ? 0 : result;

  const ball = {
    game, innings, over, bowler, batter: s.striker, runs, wide, wicket,
    total: s.total + runs,
    wickets: s.wickets + (wicket ? 1 : 0),
    legal: s.legal + (wide ? 0 : 1),
    target: innings === 2 ? (fresh ? prev.total + 1 : prev.target) : null,
  };

  let striker = s.striker, partner = s.partner;
  if (wicket) striker = BATTERS[Math.min(ball.wickets + 1, 10)];
  if (!wide && runs % 2 === 1) [striker, partner] = [partner, striker];
  if (!wide && ball.legal % 6 === 0) [striker, partner] = [partner, striker];
  return { ...ball, striker, partner };
}
