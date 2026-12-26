const LIMIT = 150_000;

/** Make a phone photo small enough for a report: a JPEG of at most 150 KB, as base64. */
export async function photoForClaim(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = document.createElement("img");
    img.src = url;
    await img.decode().catch(() => {
      throw Error("We cannot open this photo. Please choose another one.");
    });
    for (const side of [1280, 1000, 800, 600]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = canvas.getContext("2d");
      if (!g) break;
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.8, 0.6, 0.45]) {
        const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1];
        if (base64.length * 0.75 <= LIMIT) return base64;
      }
    }
    throw Error("This photo is too large. Please choose another one.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
