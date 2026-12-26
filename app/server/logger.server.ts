/** サーバー側の想定外のエラーを標準エラーへ出す。入力値は渡さないこと（SE-3）。 */
export function logError(where: string, error: unknown): void {
  // biome-ignore lint/suspicious/noConsole: ログ出力はこの関数に集約している
  console.error(`[error] ${new Date().toISOString()} ${where}`, error);
}
