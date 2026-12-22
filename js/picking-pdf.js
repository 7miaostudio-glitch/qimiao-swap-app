export async function downloadPickingPdf(name, items) {
    const pictures = await Promise.all(items.map(async item => {
        if (!item.photo) return null;
        const picture = new Image();
        picture.src = item.photo;
        try {
            await picture.decode();
            return picture;
        } catch {
            return null;
        }
    }));
    const width = 105 * 72 / 25.4;
    const height = 148 * 72 / 25.4;
    const canvas = document.createElement('canvas');
    const scale = 3;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.textBaseline = 'top';
    const font = 'system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    const margin = 19;
    const right = width - margin;
    const pages = [];
    let y;

    const line = (at, shade = '#c5c5c5') => {
        ctx.strokeStyle = shade;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.moveTo(margin, at);
        ctx.lineTo(right, at);
        ctx.stroke();
    };
    const wrap = (value, maxWidth) => {
        const lines = [''];
        for (const char of String(value ?? '').replace(/\s+/g, ' ')) {
            const last = lines.length - 1;
            if (lines[last] && ctx.measureText(lines[last] + char).width > maxWidth) lines.push(char.trimStart());
            else lines[last] += char;
        }
        return lines;
    };
    const page = () => {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width / scale, canvas.height / scale);
        ctx.fillStyle = '#111';
        ctx.font = 'bold 10px ' + font;
        ctx.fillText('QIMIAO STUDIO', margin, 20);
        ctx.font = 'bold 16px ' + font;
        ctx.fillText('拣货单  /  Pick List', margin, 37);
        ctx.font = '12px ' + font;
        const nameLines = wrap('互换名字：' + (name || '未填写'), right - margin);
        if (nameLines.length > 3) nameLines.splice(2, nameLines.length - 2, nameLines[2] + '…');
        nameLines.forEach((entry, i) => ctx.fillText(entry, margin, 63 + i * 15, right - margin));
        y = 67 + nameLines.length * 15;
        line(y, '#222');
        y += 8;
        ctx.font = 'bold 10px ' + font;
        ctx.fillText('物料 / Item', margin + 23, y);
        ctx.textAlign = 'right';
        ctx.fillText('数量 / Qty', right, y);
        ctx.textAlign = 'left';
        y += 17;
    };
    const finish = () => {
        ctx.font = '9px ' + font;
        ctx.textAlign = 'right';
        ctx.fillText(String(pages.length + 1), right, height - 24);
        ctx.textAlign = 'left';
        const jpeg = atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1]);
        pages.push(Uint8Array.from(jpeg, char => char.charCodeAt(0)));
    };

    page();
    for (const [index, item] of items.entries()) {
        const picture = pictures[index];
        const textX = margin + (picture ? 61 : 23);
        const rowMinimum = picture ? 42 : 28;
        ctx.font = '12px ' + font;
        const lines = wrap(item.name, right - textX - 45);
        for (let offset = 0; offset < lines.length;) {
            if (y + rowMinimum > height - 40) {
                finish();
                page();
                ctx.font = '12px ' + font;
            }
            const length = Math.min(lines.length - offset, Math.floor((height - 44 - y) / 15));
            if (!offset) {
                ctx.strokeStyle = '#222';
                ctx.lineWidth = 0.85;
                ctx.strokeRect(margin + 2, y + 2, 11, 11);
                if (picture) {
                    const ratio = 32 / Math.max(picture.naturalWidth, picture.naturalHeight);
                    const drawWidth = picture.naturalWidth * ratio;
                    const drawHeight = picture.naturalHeight * ratio;
                    ctx.drawImage(picture, margin + 23 + (32 - drawWidth) / 2, y + (32 - drawHeight) / 2, drawWidth, drawHeight);
                }
                ctx.textAlign = 'right';
                ctx.fillText(String(item.qty), right, y + 1, 37);
                ctx.textAlign = 'left';
            }
            for (let i = 0; i < length; i++) {
                ctx.fillText(lines[offset + i], textX, y + 1 + i * 15);
            }
            offset += length;
            y += Math.max(rowMinimum, length * 15 + 9);
            line(y - 5);
        }
    }
    finish();

    const pdf = makePickingPdf(pages, width, height, canvas.width, canvas.height);
    const href = URL.createObjectURL(pdf);
    const link = document.createElement('a');
    const safeName = String(name || 'exchange').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80);
    link.href = href;
    link.download = 'Pick List A6 - ' + safeName + '.pdf';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 30000);
}

// Each rendered page is embedded as a JPEG so printed Chinese labels use the device's fonts.
function makePickingPdf(images, width, height, pixelWidth, pixelHeight) {
    const encoder = new TextEncoder();
    const parts = [];
    const offsets = [0];
    let position = 0;
    const append = (value) => {
        const bytes = typeof value === 'string' ? encoder.encode(value) : value;
        parts.push(bytes);
        position += bytes.length;
    };
    const object = (id, ...values) => {
        offsets[id] = position;
        append(id + ' 0 obj\n');
        values.forEach(append);
        append('\nendobj\n');
    };
    const w = width.toFixed(4);
    const h = height.toFixed(4);
    append('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Count ' + images.length + ' /Kids [' +
        images.map((_, i) => (3 + i * 3) + ' 0 R').join(' ') + '] >>');
    for (const [i, jpeg] of images.entries()) {
        const id = 3 + i * 3;
        const draw = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Photo Do Q\n';
        object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h +
            '] /Resources << /XObject << /Photo ' + (id + 1) + ' 0 R >> >> /Contents ' + (id + 2) + ' 0 R >>');
        object(id + 1, '<< /Type /XObject /Subtype /Image /Width ' + pixelWidth +
            ' /Height ' + pixelHeight + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
            jpeg.length + ' >>\nstream\n', jpeg, '\nendstream');
        object(id + 2, '<< /Length ' + draw.length + ' >>\nstream\n', draw, 'endstream');
    }
    const xref = position;
    append('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) append(String(offset).padStart(10, '0') + ' 00000 n \n');
    append('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
}
