// 测试用的假 python：把正在合成的文字打到三个地方——stderr、stdout 上的非协议行、对不上号的回应。
import { writeFileSync } from "node:fs";

process.stderr.write("loading model...\n正在合成：ENGINE-STDERR-TEXT\n");
process.stdout.write("progress: ENGINE-PLAIN-TEXT\n");
process.stdout.write(JSON.stringify({ type: "done", id: "nobody", text: "ENGINE-REPLY-TEXT" }) + "\n");
process.stdout.write(JSON.stringify({ type: "ready", engine: "indextts2", engineVersion: "fake-1", loadMs: 1 }) + "\n");

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let index = buffer.indexOf("\n");
  while (index >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    index = buffer.indexOf("\n");
    if (line === "") continue;
    const request = JSON.parse(line);
    if (request.type === "shutdown") process.exit(0);
    if (request.type !== "synth") continue;
    writeFileSync(request.out, Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(2044, 7)]));
    process.stdout.write(JSON.stringify({ type: "done", id: request.id, ms: 1, durationMs: 1200, sampleRate: 22050 }) + "\n");
  }
});
