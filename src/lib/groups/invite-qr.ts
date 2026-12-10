/**
 * The QR code of an invite link as a PNG data URL. The generator loads on demand, so it only
 * costs the first person who opens the dialog.
 */
export async function inviteQrDataUrl(url: string): Promise<string> {
	const QRCode = await import('qrcode');
	return QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: 512 });
}
