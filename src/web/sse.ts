// fetch の POST + ReadableStream で SSE フレームをパースする
// (EventSource は GET しか使えないため、この方式でストリーミング応答を受ける)

export async function readSSEStream(
  res: Response,
  onEvent: (event: string, data: string) => void,
): Promise<void> {
  const body = res.body;
  if (!body) throw new Error("応答ストリームがありません");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const emit = (frame: string) => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
      // ":" で始まる行(コメント)は無視する
    }
    if (dataLines.length > 0) onEvent(event, dataLines.join("\n"));
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      emit(buffer.slice(0, idx));
      buffer = buffer.slice(idx + 2);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim() !== "") emit(buffer);
}
