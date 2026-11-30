(() => {
  "use strict";

  const width = 595;
  const height = 842;
  const inset = 54;
  const contentWidth = width - 2 * inset;
  const dark = "#172e24";
  const green = "#215b42";
  const muted = "#476055";

  function writeText(ctx, text, x, top, maxWidth, size, leading, color = dark, weight = 400) {
    ctx.font = `${weight} ${size}px Arial, sans-serif`;
    ctx.fillStyle = color;
    let y = top;
    let line = "";
    const flush = () => {
      if (!line) return;
      ctx.fillText(line, x, y);
      y += leading;
      line = "";
    };
    for (const word of String(text || "").trim().split(/\s+/u)) {
      if (ctx.measureText(line ? `${line} ${word}` : word).width <= maxWidth) {
        line += (line ? " " : "") + word;
        continue;
      }
      flush();
      if (ctx.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }
      for (const character of word) {
        if (ctx.measureText(line + character).width > maxWidth) flush();
        line += character;
      }
    }
    flush();
    return y;
  }

  async function renderPage(data) {
    const canvas = document.createElement("canvas");
    canvas.width = width * 3;
    canvas.height = height * 3;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Браузер не смог подготовить PDF. Попробуйте печать документа.");
    ctx.scale(3, 3);
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = green;
    ctx.fillRect(inset, 54, 36, 4);
    writeText(ctx, "VolunteerPlan", inset, 69, contentWidth, 18, 23, green, 700);
    writeText(ctx, data.issued, inset, 107, contentWidth, 11, 16, muted);
    let y = writeText(ctx, data.title, inset, 148, contentWidth, 32, 40, dark, 700) + 24;
    y = writeText(ctx, data.name, inset, y, contentWidth, 25, 32, dark, 700) + 16;
    y = writeText(ctx, data.description, inset, y, contentWidth, 15, 23) + 13;
    y = writeText(ctx, data.scope, inset, y, contentWidth, 13, 21, muted) + 24;

    ctx.fillStyle = "#edf5ef";
    ctx.fillRect(inset, y, contentWidth, 71);
    const second = inset + contentWidth / 2;
    writeText(ctx, "Смены с участием", inset + 15, y + 14, 205, 11, 15, muted);
    writeText(ctx, data.shiftCount, inset + 15, y + 35, 205, 24, 29, dark, 700);
    writeText(ctx, "Подтверждённые часы", second + 15, y + 14, 205, 11, 15, muted);
    writeText(ctx, data.confirmedHours, second + 15, y + 35, 205, 24, 29, dark, 700);

    ctx.fillStyle = "#d7e5db";
    ctx.fillRect(inset, 724, contentWidth, 1);
    writeText(ctx, data.footer, inset, 741, contentWidth, 10, 15, muted);
    const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.96));
    if (!jpeg) throw new Error("Не удалось сформировать PDF.");
    return { width: canvas.width, height: canvas.height, bytes: new Uint8Array(await jpeg.arrayBuffer()) };
  }

  function encodePdf(image) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let length = 0;
    const append = (value) => {
      const bytes = typeof value === "string" ? encoder.encode(value) : value;
      parts.push(bytes);
      length += bytes.length;
    };
    function object(...values) {
      offsets.push(length);
      append(`${offsets.length - 1} 0 obj\n`);
      for (const value of values) append(value);
      append("\nendobj\n");
    }
    const paint = `q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`;
    append("%PDF-1.4\n");
    object("<< /Type /Catalog /Pages 2 0 R >>");
    object("<< /Type /Pages /Count 1 /Kids [3 0 R] >>");
    object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`);
    object(`<< /Length ${paint.length} >>\nstream\n`, paint, "endstream");
    object(`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`,
      image.bytes, "\nendstream");
    const xref = length;
    append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, "0")} 00000 n \n`);
    append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  window.volunteerPlanPdf = async (data, filename) => {
    const url = URL.createObjectURL(encodePdf(await renderPage(data)));
    const download = document.createElement("a");
    download.href = url;
    download.download = filename;
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
})();

