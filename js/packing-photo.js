export const packingPhotoMaxBytes = 300_000_000;
const packingPhotoMaxDataLength = 32000;

async function compressPackingPhoto(file, url) {
    let bitmap;
    if (file.size > 20_000_000 && typeof createImageBitmap === 'function') {
        try {
            bitmap = await createImageBitmap(file, { resizeWidth: 960, resizeQuality: 'high' });
        } catch {
            // Use the browser's image decoder if resized bitmap decoding is unavailable.
        }
    }
    try {
        let image = bitmap;
        if (!image) {
            image = new Image();
            image.src = url;
            try {
                await image.decode();
            } catch {
                throw Error('这台设备无法读取该照片。请换用 JPG、PNG，或用相机重新拍摄。');
            }
        }
        const width = bitmap ? bitmap.width : image.naturalWidth;
        const height = bitmap ? bitmap.height : image.naturalHeight;
        if (!width || !height) throw Error('这张照片没有可读取的尺寸。');

        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) throw Error('设备暂时无法处理照片，请刷新后重试。');
        const maxJpegBytes = Math.floor((packingPhotoMaxDataLength - 'data:image/jpeg;base64,'.length) / 4) * 3;
        for (const size of [960, 720, 540, 400, 300, 220, 160, 112, 80]) {
            const scale = Math.min(1, size / Math.max(width, height));
            canvas.width = Math.max(1, Math.round(width * scale));
            canvas.height = Math.max(1, Math.round(height * scale));
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            for (const quality of [0.82, 0.64, 0.48, 0.32]) {
                const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
                if (!jpeg || jpeg.type !== 'image/jpeg' || jpeg.size > maxJpegBytes) continue;
                const photo = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.onerror = () => reject(Error('处理照片时读取失败，请重试。'));
                    reader.readAsDataURL(jpeg);
                });
                if (photo.length <= packingPhotoMaxDataLength) return photo;
            }
        }
        throw Error('设备未能生成可同步的照片，请重试，或换一张照片。');
    } finally {
        bitmap?.close();
    }
}

export async function preparePackingPhotos(batch) {
    const fresh = [];
    for (const file of batch.files) {
        const url = URL.createObjectURL(file);
        try { fresh.push(await compressPackingPhoto(file, url)); }
        finally { URL.revokeObjectURL(url); }
    }
    const count = batch.previousCount + fresh.length;
    if (count === 1) return { photo: fresh[0], count };

    const canvas = document.createElement('canvas');
    const cell = 420;
    canvas.width = cell * 2;
    canvas.height = count === 2 ? cell : cell * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const decode = async src => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
    };
    if (batch.previousCount) {
        const previous = await decode(batch.originalPhoto);
        if (batch.previousCount === 2) {
            ctx.drawImage(previous, 0, 0, cell * 2, cell);
        } else {
            drawTile(previous, 0);
        }
    }
    for (let i = 0; i < fresh.length; i++) {
        drawTile(await decode(fresh[i]), batch.previousCount + i);
    }
    function drawTile(image, index) {
        const ratio = (cell - 12) / Math.max(image.naturalWidth, image.naturalHeight);
        const w = image.naturalWidth * ratio;
        const h = image.naturalHeight * ratio;
        const x = index % 2 * cell + (cell - w) / 2;
        const y = Math.floor(index / 2) * cell + (cell - h) / 2;
        ctx.drawImage(image, x, y, w, h);
    }
    const photo = await compressPackingPhoto({ size: 0 }, canvas.toDataURL('image/jpeg', 0.92));
    return { photo, count };
}
