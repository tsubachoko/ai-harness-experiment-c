import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** ブラウザ側のスクリプトが動き始めたら true。確認ダイアログが要る操作はそれまで押せなくする。 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
