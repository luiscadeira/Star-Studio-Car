import QRCode from 'qrcode';
import { PixKeyType } from '../types';
import { normalizePixKeyForBrCode } from './brazil';

function sanitizeAscii(text: string, maxLen: number): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 \-./]/g, '')
    .trim()
    .slice(0, maxLen)
    .toUpperCase();
}

function tlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
}

/**
 * CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF) required by Banco Central BR Code (Pix).
 */
function crc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface PixPayloadInput {
  pixKey: string;
  pixKeyType?: PixKeyType;
  merchantName: string;
  merchantCity?: string;
  amount?: number;
  txId?: string;
}

/**
 * Builds a valid static EMVCo Pix "Copia e Cola" payload (BR Code specification).
 */
export function buildPixCopyPastePayload({
  pixKey,
  pixKeyType,
  merchantName,
  merchantCity = 'BRASIL',
  amount,
  txId = 'STARSTUDIO',
}: PixPayloadInput): string {
  const cleanKey = normalizePixKeyForBrCode(pixKey, pixKeyType);
  if (!cleanKey) return '';

  const name = sanitizeAscii(merchantName || 'STAR STUDIO CAR', 25) || 'STAR STUDIO CAR';
  const city = sanitizeAscii(merchantCity || 'BRASIL', 15) || 'BRASIL';
  const cleanTxId =
    txId
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 25) || '***';

  const merchantAccountInfo = tlv('00', 'br.gov.bcb.pix') + tlv('01', cleanKey);
  const additionalData = tlv('05', cleanTxId);

  let payload = '';
  payload += tlv('00', '01'); // Payload Format Indicator
  payload += tlv('26', merchantAccountInfo); // Merchant Account Information
  payload += tlv('52', '0000'); // Merchant Category Code
  payload += tlv('53', '986'); // Currency: BRL (986)

  if (amount !== undefined && Number.isFinite(amount) && amount > 0) {
    payload += tlv('54', amount.toFixed(2));
  }

  payload += tlv('58', 'BR'); // Country Code
  payload += tlv('59', name); // Merchant Name
  payload += tlv('60', city); // Merchant City
  payload += tlv('62', additionalData); // Additional Data Field Template
  payload += '6304'; // CRC16 header

  return payload + crc16Ccitt(payload);
}

export async function generatePixQrDataUrl(
  payload: string,
  size = 180
): Promise<string> {
  if (!payload) return '';
  return QRCode.toDataURL(payload, {
    width: size,
    margin: 1,
    color: {
      dark: '#111418',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

/**
 * Compresses an uploaded photo into a lightweight JPEG data URL for fast local persistence & printing.
 */
export function compressImageFile(file: File, maxDimension = 900, quality = 0.76): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem inválido'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponível'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Resizes an uploaded studio logo to a crisp PNG data URL preserving transparent backgrounds.
 */
export function compressLogoFile(file: File, maxDimension = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler logotipo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem inválido'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
        const height = Math.max(1, Math.round((img.height || maxDimension) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponível'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
