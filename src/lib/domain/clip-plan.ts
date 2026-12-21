/** Fewest clips that preserve every cut and the requested running time. */
export function planClips(seconds: number[], min: number, max: number): number[] | null {
  const best: (number[] | null)[] = Array(seconds.length + 1).fill(null);
  best[seconds.length] = [];
  for (let i = seconds.length - 1; i >= 0; i--) {
    let total = 0;
    for (let j = i; j < seconds.length; j++) {
      total = Math.round((total + seconds[j]) * 10) / 10;
      if (total > max) break;
      const tail = best[j + 1];
      const current = best[i];
      if (total >= min && tail && (!current || tail.length + 1 <= current.length))
        best[i] = [total, ...tail];
    }
  }
  return best[0];
}
