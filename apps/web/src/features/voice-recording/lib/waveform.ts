export const WAVEFORM_BAR_COUNT = 27;

const BAR_HEIGHTS = Array.from({ length: WAVEFORM_BAR_COUNT }, (_, index) => {
  const value = 0.34 + 0.6 * Math.abs(Math.sin((index + 1) * 1.31) * Math.cos(index * 0.47));
  return Math.min(0.96, value);
});

export interface WaveformBar {
  height: string;
  animationDelay: string;
  animationDuration: string;
}

export function buildWaveformBars(maxHeight: number): WaveformBar[] {
  return BAR_HEIGHTS.map((height, index) => ({
    height: `${Math.max(6, Math.round(height * maxHeight))}px`,
    animationDelay: `${(index % 9) * 0.07}s`,
    animationDuration: `${0.85 + (index % 4) * 0.11}s`,
  }));
}
