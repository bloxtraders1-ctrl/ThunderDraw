'use strict';

(() => {
  const panel = document.querySelector('[data-brand-banners]');
  if (!panel) return;
  const cards = Array.from(panel.querySelectorAll('[data-banner-format]'));
  const code = panel.querySelector('[data-banner-code]');
  const bolt = panel.querySelector('[data-banner-bolt]');
  const download = panel.querySelector('[data-download-banner]');
  const status = panel.querySelector('[data-banner-status]');
  let format = panel.querySelector('input:checked').value;
  let revision = 0;

  function fitText(ctx, text, x, y, size, maxWidth) {
    const font = value => '700 ' + value + 'px Wigrum, Arial, sans-serif';
    ctx.font = font(size);
    const measured = ctx.measureText(text).width;
    if (measured > maxWidth) ctx.font = font(Math.floor(size * maxWidth / measured));
    ctx.fillText(text, x, y);
  }

  function render(canvas, background, portrait) {
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const ratio = Math.max(width / background.naturalWidth, height / background.naturalHeight);
    const imageWidth = background.naturalWidth * ratio;
    const imageHeight = background.naturalHeight * ratio;
    ctx.drawImage(background, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);

    const shade = portrait ? ctx.createLinearGradient(0, 0, 0, height) : ctx.createLinearGradient(0, 0, width * .60, 0);
    for (const [stop, color] of portrait
      ? [[0, '#02071470'], [.2, '#02071424'], [.43, '#02071400'], [.69, '#02071400'], [1, '#020714e0']]
      : [[0, '#040b17a0'], [.58, '#040b174d'], [1, '#040b1700']]) shade.addColorStop(stop, color);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
    const border = ctx.createLinearGradient(0, 0, width, height);
    border.addColorStop(0, '#93bed76b');
    border.addColorStop(.55, '#3c5b754f');
    border.addColorStop(1, '#93bed744');
    const inset = portrait ? 32 : 36;
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.strokeRect(inset, inset, width - 2 * inset, height - 2 * inset);

    const left = portrait ? width / 2 : width * .084;
    const brandY = height * (portrait ? .081 : .177);
    const brandSize = portrait ? 50 : 59;
    const logoWidth = portrait ? 47 : 59;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '700 ' + brandSize + 'px Wigrum, Arial, sans-serif';
    const thunderWidth = ctx.measureText('Thunder').width;
    const lockupWidth = logoWidth + 12 + thunderWidth + ctx.measureText('Draw').width;
    const brandStart = portrait ? left - lockupWidth / 2 : left;
    ctx.drawImage(bolt, brandStart, brandY - logoWidth / 2, logoWidth, logoWidth);
    ctx.fillStyle = '#f1f7fe';
    ctx.fillText('Thunder', brandStart + logoWidth + 12, brandY);
    ctx.fillStyle = '#8bdeff';
    ctx.fillText('Draw', brandStart + logoWidth + 12 + thunderWidth, brandY);

    ctx.textAlign = portrait ? 'center' : 'left';
    const titleSize = portrait ? 109 : 143;
    const titleWidth = portrait ? width * .86 : width * .44;
    ctx.fillStyle = '#f4f8ff';
    fitText(ctx, 'Claim 3', left, height * (portrait ? .169 : .402), titleSize, titleWidth);
    ctx.fillStyle = '#a9e2ff';
    fitText(ctx, 'Free Packs', left, height * (portrait ? .239 : .530), titleSize, titleWidth);

    ctx.font = '700 ' + (portrait ? 32 : 36) + 'px Wigrum, Arial, sans-serif';
    ctx.fillStyle = '#bacfe0';
    ctx.fillText('USE CODE', left, height * (portrait ? .805 : .712));
    ctx.font = '700 ' + (portrait ? 55 : 63) + 'px Wigrum, Arial, sans-serif';
    const codeWidth = Math.min(titleWidth, Math.max(portrait ? 310 : 360, ctx.measureText(code.textContent).width + 72));
    const boxX = portrait ? left - codeWidth / 2 : left;
    const boxY = height * (portrait ? .841 : .755);
    const boxHeight = portrait ? 105 : 118;
    const box = ctx.createLinearGradient(0, boxY, 0, boxY + boxHeight);
    box.addColorStop(0, '#19324b');
    box.addColorStop(1, '#0c182a');
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, codeWidth, boxHeight, 14);
    ctx.fillStyle = box;
    ctx.fill();
    ctx.strokeStyle = '#81c7ed';
    ctx.stroke();
    ctx.fillStyle = '#f1f9ff';
    ctx.textAlign = 'center';
    fitText(ctx, code.textContent, boxX + codeWidth / 2, boxY + boxHeight / 2 + 2, portrait ? 55 : 63, codeWidth - 62);
  }

  async function preview() {
    const version = ++revision;
    const card = cards.find(item => item.dataset.bannerFormat === format);
    const canvas = card.querySelector('canvas');
    const background = card.querySelector('[data-banner-background]');
    download.disabled = true;
    status.textContent = '';
    try {
      await Promise.all([background.decode(), bolt.decode(), document.fonts?.load('700 24px Wigrum')]);
      if (version !== revision) return;
      render(canvas, background, format === 'portrait');
      canvas.setAttribute('aria-label', 'ThunderDraw. Claim 3 Free Packs. Use code ' + code.textContent + '.');
      canvas.hidden = false;
      background.hidden = true;
      download.disabled = false;
    } catch {
      if (version === revision) status.textContent = 'The banner preview could not load. Try refreshing.';
    }
  }

  panel.addEventListener('change', event => {
    if (event.target.name !== 'banner-format') return;
    format = event.target.value;
    for (const card of cards) card.hidden = card.dataset.bannerFormat !== format;
    preview();
  });

  panel.closest('[data-creator-clock]').addEventListener('td:referral-code', event => {
    code.textContent = event.detail;
    preview();
  });

  download.addEventListener('click', async () => {
    const canvas = cards.find(card => card.dataset.bannerFormat === format).querySelector('canvas');
    const name = 'ThunderDraw-' + code.textContent + '-' + format + '.png';
    try {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Banner export failed.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'Banner downloaded.';
    } catch {
      status.textContent = 'Could not download the banner. Try again.';
    }
  });

  preview();
})();
