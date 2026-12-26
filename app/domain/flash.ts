/** 操作の直後に 1 度だけ表示するメッセージ。 */
export interface Flash {
  id: number;
  type: "success" | "error";
  message: string;
}
