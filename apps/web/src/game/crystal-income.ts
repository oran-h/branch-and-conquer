import { TICKS_PER_SECOND } from "@bac/shared";

const WINDOW_SECONDS = 60;
const WARNING_SECONDS = 4;

export class CrystalIncome {
  // Cumulative delivery totals at game-second boundaries, including second zero.
  private readonly totals = new Array<number>(WINDOW_SECONDS + 1).fill(0);
  private warningUntil = 0;
  rate = 0;
  falling = false;

  sample(tick: number, gathered: number): void {
    if (tick % TICKS_PER_SECOND !== 0) return;

    const second = tick / TICKS_PER_SECOND;
    const slot = second % this.totals.length;
    const cutoff = (slot + 1) % this.totals.length;
    const rate = gathered - this.totals[cutoff]!;
    this.totals[slot] = gathered;

    if (second > WINDOW_SECONDS && rate * 2 < this.rate) {
      this.warningUntil = second + WARNING_SECONDS;
    }
    if (rate > this.rate) this.warningUntil = 0;
    this.rate = rate;
    this.falling = second < this.warningUntil;
  }

  reset(): void {
    this.totals.fill(0);
    this.warningUntil = 0;
    this.rate = 0;
    this.falling = false;
  }
}

export const crystalIncome = new CrystalIncome();
