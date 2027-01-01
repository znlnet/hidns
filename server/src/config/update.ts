export function updateEnabled(args: string[]): boolean {
  const index = args.indexOf('-u');
  return index >= 0 && args[index + 1] === 'on';
}
