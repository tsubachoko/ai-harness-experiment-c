/** 受信側の速度に合わせて 1 片ずつ取り出し、大きな応答もメモリに溜めずに送る。 */
export function streamText(chunks: Iterator<string>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    pull(controller) {
      const { done, value } = chunks.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
  });
}
