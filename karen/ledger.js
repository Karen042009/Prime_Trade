export const DAYS = 30;
export const LIMIT = 1_000_000_000;
export const DAGON_STEPS = 3; // Вход + 3 догона (4 шага всего)

export function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function validMoney(value) {
  return Number.isFinite(value) && Math.abs(value) <= LIMIT && Number(value.toFixed(2)) === value;
}

export function validPlan(plan) {
  return plan && validMoney(plan.amount) && plan.amount > 0 &&
    Number.isFinite(plan.rate) && plan.rate >= 0 && plan.rate <= 1000 &&
    Array.isArray(plan.actual) && plan.actual.length === DAYS &&
    plan.actual.every(value => value === null || validMoney(value)) &&
    Array.isArray(plan.completed) && plan.completed.every(day => Number.isInteger(day) && day >= 1 && day <= DAYS) &&
    typeof plan.name === 'string' && plan.name.length <= 60;
}

export function calculate({amount, rate, actual}) {
  let balance = amount;
  return actual.map(result => {
    const startBalance = balance;
    const target = roundMoney(Math.max(0, balance) * rate / 100);
    balance = roundMoney(balance + (result ?? target));
    return {startBalance, target, balance};
  });
}

export function buildDagonLadder(baseStake, multiplier = 2.1, payout = 92, dagons = DAGON_STEPS) {
  const steps = [];
  let stake = roundMoney(baseStake);
  let spentBefore = 0;
  for (let i = 0; i <= dagons; i++) {
    if (i > 0) stake = roundMoney(stake * multiplier);
    const winProfit = roundMoney(stake * payout / 100);
    const netIfWin = roundMoney(winProfit - spentBefore);
    const totalIfLose = roundMoney(spentBefore + stake);
    steps.push({
      index: i,
      label: i === 0 ? 'Вход' : 'Догон ' + i,
      stake,
      winProfit,
      netIfWin,
      totalIfLose
    });
    spentBefore = totalIfLose;
  }
  return steps;
}
