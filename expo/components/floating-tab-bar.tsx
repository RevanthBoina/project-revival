/** Native tabs reserve their own bottom area, so only Quick view needs extra clearance. */
export function useTabBarClearance(): number {
  return 0;
}