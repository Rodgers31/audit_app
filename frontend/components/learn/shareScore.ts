const FILENAME = 'auditgava-score.png';

function scoreCard(message: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  // The site's cream and ink: readable whatever theme the reader uses.
  context.fillStyle = '#F3EEE4';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#101B14';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = 'bold 62px system-ui, sans-serif';

  const lines: string[] = [];
  let line = '';
  for (const word of message.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (line && context.measureText(longer).width > 1060) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  lines.push(line);
  const start = (canvas.height - lines.length * 84) / 2;
  lines.forEach((text, index) => context.fillText(text, canvas.width / 2, start + index * 84));
  context.font = '40px system-ui, sans-serif';
  context.fillText('auditgava.com', canvas.width / 2, start + lines.length * 84 + 8);
  return canvas;
}

/** Shares the score as a picture, or saves the picture where the browser can't share one. */
export async function shareScore(message: string): Promise<void> {
  const canvas = scoreCard(message);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No picture');
  const file = new File([blob], FILENAME, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
    }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = FILENAME;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
