import { sendAdminWebPush } from '../services/adminWebPushService';
import { normalizeBodyStyle, defaultSeatsForBody } from './RentalController';
import { buildAndBroadcastSos } from './AdminSosController';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

function saveBase64ImageToUploads(base64Input: unknown): string | null {
  if (typeof base64Input !== 'string' || !base64Input.trim()) return null;
  const trimmed = base64Input.trim();
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(trimmed);
  const rawExt = match ? match[1].toLowerCase() : 'jpg';
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const rawB64 = match ? match[2] : trimmed;

  try {
    const buffer = Buffer.from(rawB64, 'base64');
    if (!buffer.length || buffer.length > 10 * 1024 * 1024) return null;
    const uploadDir = path.resolve(__dirname, '..', '..', 'uploads');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    const fileName = `${crypto.randomBytes(10).toString('hex')}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(uploadDir, fileName), buffer);
    return `/uploads/${encodeURIComponent(fileName)}`;
  } catch (err) {
    console.error('[BASE64_UPLOAD_ERROR]:', err);
    return null;
  }
}

import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { prisma } from '../config/prisma';
import { chargeMobileMoney } from '../services/mobileMoneyService';
import { getIo } from '../server';
import { formatPhoneNumber, isValidBissauPhone } from '../services/mobileMoneyService';
import { sendSmsOtp } from '../services/smsService';

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;

if (!JWT_SECRET || !JWT_REFRESH_SECRET) {
  throw new Error('❌ [AUTH] FATAL: JWT_SECRET e JWT_REFRESH_SECRET devem estar configurados nas variáveis de ambiente.');
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

const sanitize = (text?: string): string => {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/[^\w]/g, '').toUpperCase();
};

const sanitizeText = (text?: string, maxLength = 255): string => {
  if (!text || typeof text !== 'string') return '';
  return text.trim().slice(0, maxLength);
};

const isValidCoordinate = (lat: any, lng: any): boolean => {
  if (lat === null || lng === null || typeof lat === 'boolean' || typeof lng === 'boolean') return false;
  const l = Number(lat);
  const lg = Number(lng);
  return Number.isFinite(l) && Number.isFinite(lg) && l >= -90 && l <= 90 && lg >= -180 && lg <= 180;
};

const DISABLED_STATUSES = ['SUSPENDED', 'BANNED', 'REJECTED', 'INACTIVE'];

export class DriverAuthController {

  // ==========================================
  // 🔑 LOGIN DO MOTORISTA
  // ==========================================
  async login(req: Request, res: Response): Promise<Response> {
    try {
      const { password, deviceToken } = req.body;
      const rawPhone = req.body.phone ? String(req.body.phone) : '';

      if (!rawPhone || !password) {
        return res.status(400).json({ success: false, error: 'Telefone e senha são obrigatórios.' });
      }

      const formattedPhone = formatPhoneNumber(rawPhone);

      const driver = await prisma.driver.findFirst({
        where: {
          OR: [
            { phone: formattedPhone },
            { phone: rawPhone.trim() }
          ]
        }
      });

      const dummyHash = '$2b$12$e8Y547uXN8L8i0S9sS9O9e0mQxV1L3yS0N0c0W0X0Y0Z0a0b0c0d';
      const hashToCompare = driver ? driver.passwordHash : dummyHash;
      const isValidPassword = await bcrypt.compare(String(password), hashToCompare);

      if (!driver || !isValidPassword) {
        return res.status(401).json({ success: false, error: 'Credenciais inválidas.' });
      }

      if (DISABLED_STATUSES.includes((driver.status || '').toUpperCase())) {
        return res.status(403).json({ success: false, error: 'Sua conta de motorista está suspensa, rejeitada ou inativa.' });
      }

      const accessToken = jwt.sign(
        { id: driver.id, role: 'DRIVER', status: driver.status },
        JWT_SECRET!,
        { expiresIn: '365d' }
      );

      const refreshToken = jwt.sign(
        { id: driver.id, role: 'DRIVER' },
        JWT_REFRESH_SECRET!,
        { expiresIn: '3650d' }
      );

      const cleanDeviceToken = deviceToken ? sanitizeText(String(deviceToken), 255) : undefined;

      await prisma.driver.update({
        where: { id: driver.id },
        data: {
          refreshTokenHash: hashToken(refreshToken),
          ...(cleanDeviceToken && { deviceToken: cleanDeviceToken })
        }
      });

      return res.json({
        success: true,
        message: 'Login realizado com sucesso!',
        accessToken,
        refreshToken,
        driver: {
          id: driver.id,
          fullName: driver.fullName,
          phone: driver.phone,
          status: driver.status,
          vehiclePlate: driver.vehiclePlate,
          vehicleBrand: driver.vehicleBrand,
          vehicleType: driver.vehicleType,
          vehicleColor: driver.vehicleColor,
          documentNumber: driver.documentNumber,
          documentType: driver.documentType,
          profilePicture: driver.profilePicture,
          walletBalance: Number(driver.walletBalance || 0),
          ratingAverage: Number(driver.ratingAverage || 5.0)
        },
      });
    } catch (error: any) {
      console.error('❌ [LOGIN MOTORISTA ERROR]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao fazer login.' });
    }
  }

  // ==========================================
  // 📲 0. SOLICITAR CÓDIGO OTP PARA CADASTRO DE MOTORISTA
  // ==========================================
  async requestRegistrationOtp(req: Request, res: Response): Promise<Response> {
    try {
      const { phone } = req.body || {};
      if (!phone) {
        return res.status(400).json({ success: false, error: 'Número de telefone é obrigatório.' });
      }

      const formattedPhone = formatPhoneNumber(String(phone));
      if (!isValidBissauPhone(formattedPhone)) {
        return res.status(400).json({ success: false, error: 'Informe um número válido da Guiné-Bissau (+245).' });
      }

      let [driverExists, passengerExists] = await Promise.all([
        prisma.driver.findFirst({ where: { phone: formattedPhone } }),
        prisma.passenger.findFirst({ where: { phone: formattedPhone } }),
      ]);

      if (driverExists?.deletedAt) {
        const stamp = `${Date.now().toString().slice(-8)}_${Math.floor(10 + Math.random() * 89)}`;
        await prisma.driver.update({
          where: { id: driverExists.id },
          data: { phone: `del_d_${stamp}`, status: 'INACTIVE' },
        });
        driverExists = null;
      }
      if (passengerExists?.deletedAt) {
        const stamp = `${Date.now().toString().slice(-8)}_${Math.floor(10 + Math.random() * 89)}`;
        await prisma.passenger.update({
          where: { id: passengerExists.id },
          data: { phone: `del_p_${stamp}`, status: 'INACTIVE' },
        });
        passengerExists = null;
      }

      if (driverExists || passengerExists) {
        return res.status(409).json({
          success: false,
          error: 'Este número de telefone já está cadastrado na plataforma.',
        });
      }

      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const otpHash = await bcrypt.hash(otpCode, 10);

      const smsSent = await sendSmsOtp(formattedPhone, otpCode, 'REGISTER');
      if (!smsSent) {
        return res.status(500).json({
          success: false,
          error: 'Falha ao enviar o SMS de verificação. Verifique o número e tente novamente.',
        });
      }

      const otpToken = jwt.sign(
        { phone: formattedPhone, otpHash, purpose: 'DRIVER_REGISTER' },
        JWT_SECRET!,
        { expiresIn: '15m' }
      );

      return res.status(200).json({
        success: true,
        otpToken,
        message: 'Código de verificação enviado por SMS com sucesso.',
      });
    } catch (error: any) {
      console.error('❌ Erro em requestRegistrationOtp:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao enviar código SMS.' });
    }
  }

  // ==========================================
  // 📲 1. SOLICITAR CÓDIGO OTP VIA SMS PARA RECUPERAÇÃO DE SENHA
  // ==========================================
  async requestForgotPasswordOtp(req: Request, res: Response): Promise<Response> {
    try {
      const { phone } = req.body;
      if (!phone) {
        return res.status(400).json({ success: false, error: 'Número de telefone é obrigatório.' });
      }

      const formattedPhone = formatPhoneNumber(String(phone));

      const driver = await prisma.driver.findFirst({
        where: {
          OR: [
            { phone: formattedPhone },
            { phone: String(phone).trim() }
          ]
        }
      });

      if (!driver) {
        return res.status(200).json({
          success: true,
          message: 'Se o número estiver cadastrado, o código SMS será enviado.'
        });
      }

      if (driver.lastResetAttempt) {
        const diffInSeconds = (new Date().getTime() - new Date(driver.lastResetAttempt).getTime()) / 1000;
        if (diffInSeconds < 60) {
          return res.status(429).json({
            success: false,
            error: 'Aguarde 60 segundos antes de solicitar um novo código SMS.'
          });
        }
      }

      const otpCode = crypto.randomInt(100000, 1000000).toString();
      const otpCodeHash = await bcrypt.hash(otpCode, 10);
      const otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

      await prisma.driver.update({
        where: { id: driver.id },
        data: {
          otpCodeHash,
          otpExpiresAt,
          lastResetAttempt: new Date(),
        },
      });

      const smsSent = await sendSmsOtp(driver.phone, otpCode);

      if (!smsSent) {
        return res.status(500).json({
          success: false,
          error: 'Falha ao enviar o SMS de verificação. Tente novamente em instantes.'
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Código de verificação enviado por SMS com sucesso.'
      });
    } catch (error: any) {
      console.error('❌ Erro em requestForgotPasswordOtp:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao processar solicitação de recuperação.' });
    }
  }

  async forgotPassword(req: Request, res: Response): Promise<Response> {
    return this.requestForgotPasswordOtp(req, res);
  }

  // ==========================================
  // 🔐 2. VALIDAR CÓDIGO OTP E DEFINIR NOVA SENHA
  // ==========================================
  async resetPasswordWithOtp(req: Request, res: Response): Promise<Response> {
    try {
      const { phone, otpCode, code, newPassword } = req.body;
      const effectiveOtp = String(otpCode || code || '').trim();

      if (!phone || !effectiveOtp || !newPassword) {
        return res.status(400).json({
          success: false,
          error: 'Telefone, código OTP e nova senha são obrigatórios.'
        });
      }

      if (String(newPassword).length < 6) {
        return res.status(400).json({
          success: false,
          error: 'A nova senha deve ter no mínimo 6 caracteres.'
        });
      }

      const formattedPhone = formatPhoneNumber(String(phone));

      const driver = await prisma.driver.findFirst({
        where: {
          OR: [
            { phone: formattedPhone },
            { phone: String(phone).trim() }
          ]
        }
      });

      if (!driver || !driver.otpCodeHash || !driver.otpExpiresAt) {
        return res.status(400).json({
          success: false,
          error: 'Solicitação de recuperação inválida ou expirada.'
        });
      }

      if (new Date() > new Date(driver.otpExpiresAt)) {
        return res.status(400).json({
          success: false,
          error: 'O código de verificação expirou. Solicite um novo código.'
        });
      }

      // 🛡️ CORREÇÃO DE SEGURANÇA: Validar OTP corretamente usando bcrypt.compare
      const isOtpValid = await bcrypt.compare(effectiveOtp, driver.otpCodeHash);

      if (!isOtpValid) {
        return res.status(400).json({
          success: false,
          error: 'Código de verificação incorreto.'
        });
      }

      const newPasswordHash = await bcrypt.hash(String(newPassword), 12);

      await prisma.driver.update({
        where: { id: driver.id },
        data: {
          passwordHash: newPasswordHash,
          otpCodeHash: null,
          otpExpiresAt: null,
        },
      });

      return res.status(200).json({
        success: true,
        message: 'Senha redefinida com sucesso! Você já pode fazer login.'
      });
    } catch (error: any) {
      console.error('❌ Erro em resetPasswordWithOtp:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao redefinir a senha.' });
    }
  }

  async resetPassword(req: Request, res: Response): Promise<Response> {
    return this.resetPasswordWithOtp(req, res);
  }

  // ==========================================
  // 📝 REGISTRO DE MOTORISTA
  // ==========================================
  async register(req: Request, res: Response): Promise<Response> {
    try {
      const {
        fullName, vehicleModel, vehicleBrand, password, vehicleColor, vehicleType, documentType
      } = req.body;

      const rawPhone = req.body.phone ? String(req.body.phone).trim() : '';
      const formattedPhone = formatPhoneNumber(rawPhone);

      const vehiclePlate = sanitize(req.body.vehiclePlate) || `P-${Date.now().toString().slice(-6)}`;
      const documentNumber = sanitize(req.body.documentNumber) || `DOC-${Date.now().toString().slice(-6)}`;
      const cleanFullName = sanitizeText(fullName, 120);
      const cleanVehicleBrand = sanitizeText(vehicleBrand || vehicleModel, 80) || 'Não informado';
      const cleanVehicleColor = sanitizeText(vehicleColor, 40) || 'Branco';

      if (!isValidBissauPhone(formattedPhone)) {
        return res.status(400).json({ success: false, error: 'O número de telefone deve ser válido para a Guiné-Bissau (+245).' });
      }

      if (!cleanFullName || !password) {
        return res.status(400).json({ success: false, error: 'Nome completo e senha são obrigatórios.' });
      }

      if (String(password).length < 6) {
        return res.status(400).json({ success: false, error: 'A senha deve conter no mínimo 6 caracteres.' });
      }

      const [driverPhone, passengerPhone] = await Promise.all([
        prisma.driver.findFirst({ where: { phone: formattedPhone } }),
        prisma.passenger.findFirst({ where: { phone: formattedPhone } }),
      ]);

      if (driverPhone || passengerPhone) {
        return res.status(409).json({ success: false, error: 'Este número de telefone já está cadastrado na plataforma.' });
      }

      if (req.body.documentNumber) {
        const [driverDoc, passengerDoc] = await Promise.all([
          prisma.driver.findFirst({ where: { documentNumber } }),
          prisma.passenger.findFirst({ where: { documentNumber } }),
        ]);
        if (driverDoc || passengerDoc) {
          return res.status(409).json({ success: false, error: 'Este número de documento já está vinculado a outra conta na plataforma.' });
        }
      }

      if (req.body.vehiclePlate) {
        const existingPlate = await prisma.driver.findFirst({ where: { vehiclePlate } });
        if (existingPlate) {
          return res.status(409).json({ success: false, error: 'Esta matrícula/placa de veículo já está cadastrada na plataforma.' });
        }
      }

      // Cadastro direto sem exigencia de codigo SMS OTP (SMS mantido apenas em Esqueci a Senha)

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;

      const selfieFile = files?.['profilePicture']?.[0] || files?.['selfie']?.[0] || files?.['photo']?.[0] || (req as any).file;
      const licenseFrontFile = files?.['documentFront']?.[0] || files?.['licenseFront']?.[0] || files?.['cnhPhoto']?.[0] || files?.['document']?.[0];
      const licenseBackFile = files?.['documentBack']?.[0] || files?.['licenseBack']?.[0] || files?.['vehiclePhoto']?.[0];

      const profilePicture = selfieFile
        ? `/uploads/${encodeURIComponent(selfieFile.filename)}`
        : saveBase64ImageToUploads(req.body.selfieBase64 || req.body.profilePictureBase64);
      const licenseFrontPicture = licenseFrontFile
        ? `/uploads/${encodeURIComponent(licenseFrontFile.filename)}`
        : saveBase64ImageToUploads(req.body.licenseFrontBase64 || req.body.documentFrontBase64);
      const licenseBackPicture = licenseBackFile
        ? `/uploads/${encodeURIComponent(licenseBackFile.filename)}`
        : saveBase64ImageToUploads(req.body.licenseBackBase64 || req.body.documentBackBase64);

      const passwordHash = await bcrypt.hash(String(password), 12);

      const parsedSeats = req.body.vehicleSeats ? parseInt(String(req.body.vehicleSeats), 10) : NaN;
      const validVehicleSeats = Number.isFinite(parsedSeats) && parsedSeats > 0 && parsedSeats <= 60 ? parsedSeats : undefined;
      const parsedYear = req.body.vehicleYear ? parseInt(String(req.body.vehicleYear), 10) : NaN;
      const validVehicleYear = Number.isFinite(parsedYear) && parsedYear >= 1985 && parsedYear <= 2030 ? parsedYear : undefined;
      const rawBodyStyle = normalizeBodyStyle(req.body.vehicleBodyStyle, vehicleType || 'TAXI');
      const wantsAc = String(req.body.hasAirConditioning || '').toLowerCase() === 'true' || req.body.hasAirConditioning === true || req.body.hasAirConditioning === '1';
      const wantsRental = String(req.body.availableForRental || '').toLowerCase() === 'true' || req.body.availableForRental === true || req.body.availableForRental === '1';
      const safeRentalScope = ['BISSAU', 'REGIONS', 'BOTH'].includes(String(req.body.rentalScope || '').toUpperCase())
        ? String(req.body.rentalScope).toUpperCase()
        : 'BOTH';
      const safeRentalFuel = ['CLIENT', 'INCLUDED'].includes(String(req.body.rentalFuelPolicy || '').toUpperCase())
        ? String(req.body.rentalFuelPolicy).toUpperCase()
        : 'CLIENT';
      const cleanModelName = sanitizeText(vehicleModel || cleanVehicleBrand, 80) || cleanVehicleBrand;

      const driver = await prisma.driver.create({
        data: {
          fullName: cleanFullName,
          phone: formattedPhone,
          passwordHash,
          vehiclePlate,
          vehicleBrand: cleanVehicleBrand,
          vehicleType: vehicleType || 'TAXI',
          vehicleColor: cleanVehicleColor,
          vehicleBodyStyle: rawBodyStyle,
          vehicleModel: cleanModelName,
          ...(validVehicleYear !== undefined && { vehicleYear: validVehicleYear }),
          hasAirConditioning: wantsAc,
          availableForRental: wantsRental,
          rentalScope: safeRentalScope,
          rentalFuelPolicy: safeRentalFuel,
          ...(validVehicleSeats !== undefined && { vehicleSeats: validVehicleSeats }),
          documentType: documentType || 'BI',
          documentNumber,
          profilePicture,
          licenseFrontPicture,
          licenseBackPicture,
          status: 'PENDING_APPROVAL'
        },
      });

      if (wantsRental) {
        const brandToken = sanitizeText(cleanVehicleBrand.split(' ')[0] || cleanVehicleBrand, 50) || 'Outro';
        await prisma.rentalVehicle.create({
          data: {
            driverId: driver.id,
            category: String(driver.vehicleType),
            bodyStyle: rawBodyStyle,
            brand: brandToken,
            model: cleanModelName,
            year: validVehicleYear ?? null,
            plate: driver.vehiclePlate,
            color: cleanVehicleColor,
            seats: validVehicleSeats || defaultSeatsForBody(rawBodyStyle),
            hasAirConditioning: wantsAc,
            withDriver: true,
            rentalScope: safeRentalScope,
            fuelPolicy: safeRentalFuel,
            isPrimary: true,
            isAvailable: true,
            approvalStatus: 'PENDING',
          },
        }).catch((syncErr: any) => console.warn('[RENTAL_VEHICLE_SYNC_WARN]', syncErr?.message));
      }

      const regIo = getIo();
      if (regIo) {
        regIo.to('admin_dashboard').emit('admin:activity_notification', {
          id: `drv-reg-${driver.id}-${Date.now()}`,
          category: 'DRIVER_REGISTER',
          title: 'Novo Motorista Cadastrado',
          message: `${driver.fullName} (${driver.vehiclePlate}) enviou documentos para aprovação.`,
          route: '/driver-requests',
          severity: 'warning',
          createdAt: new Date().toISOString(),
        });
      }

      sendAdminWebPush({
        title: 'Novo Motorista Cadastrado',
        body: `${driver.fullName} (${driver.vehiclePlate}) aguarda aprovação.`,
        route: '/driver-requests',
        tag: `drv-reg-${driver.id}`,
        urgent: false,
      }).catch(() => {});

      return res.status(201).json({
        success: true,
        message: 'Cadastro realizado com sucesso! Aguarde a aprovação do seu perfil.',
        driver: {
          id: driver.id,
          fullName: driver.fullName,
          phone: driver.phone,
          status: driver.status,
          profilePicture: driver.profilePicture
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        const targetFields = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
        if (targetFields.includes('vehiclePlate')) {
          return res.status(409).json({ success: false, error: 'Esta matrícula/placa de veículo já está cadastrada na plataforma.' });
        }
        if (targetFields.includes('documentNumber')) {
          return res.status(409).json({ success: false, error: 'Este número de documento já está cadastrado na plataforma.' });
        }
        return res.status(409).json({ success: false, error: 'Estes dados já estão cadastrados na plataforma.' });
      }
      console.error('❌ [REGISTRO MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno no servidor ao cadastrar motorista.' });
    }
  }

  // ==========================================
  // 🚨 BOTÃO DE EMERGÊNCIA (SOS)
  // ==========================================
  async triggerSos(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      const { rideId, latitude, longitude, audioBase64 } = req.body;

      if (!driverId) {
        return res.status(401).json({ success: false, error: 'Motorista não autenticado.' });
      }

      if (!isValidCoordinate(latitude, longitude)) {
        return res.status(400).json({ success: false, error: 'Coordenadas de emergência inválidas.' });
      }

      const sosAlert = await prisma.sosAlert.create({
        data: {
          driverId,
          rideId: rideId ? String(rideId) : null,
          lat: Number(latitude),
          lng: Number(longitude),
          userType: 'DRIVER',
          audioUrl: audioBase64 ? String(audioBase64) : null,
          status: 'ACTIVE',
        },
        include: {
          driver: {
            select: { fullName: true, phone: true, vehiclePlate: true, vehicleBrand: true },
          },
          ride: {
            select: { id: true, originAddress: true, destinationAddress: true },
          },
        },
      });

      const io = getIo();
      await buildAndBroadcastSos(io, sosAlert.id);

      return res.status(201).json({ success: true, sosId: sosAlert.id });
    } catch (error: any) {
      console.error('❌ Erro ao disparar SOS do motorista:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao acionar emergência.' });
    }
  }

  // ==========================================
  // 🔄 REFRESH TOKEN
  // ==========================================
  async refreshToken(req: Request, res: Response): Promise<Response> {
    try {
      const { refreshToken } = req.body;
      if (!refreshToken || typeof refreshToken !== 'string') {
        return res.status(400).json({ success: false, error: 'Refresh Token não fornecido.' });
      }

      const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET!) as { id: string; role: string };
      const driver = await prisma.driver.findUnique({ where: { id: decoded.id } });

      const incomingHash = hashToken(refreshToken);

      if (!driver || DISABLED_STATUSES.includes((driver.status || '').toUpperCase()) || driver.refreshTokenHash !== incomingHash) {
        return res.status(403).json({ success: false, error: 'Refresh Token inválido, revogado ou conta suspensa.' });
      }

      const accessToken = jwt.sign(
        { id: driver.id, role: 'DRIVER', status: driver.status },
        JWT_SECRET!,
        { expiresIn: '365d' }
      );

      return res.json({ success: true, accessToken });
    } catch (error) {
      return res.status(401).json({ success: false, error: 'Refresh Token inválido ou expirado.' });
    }
  }

  // ==========================================
  // 👤 CONSULTAR PERFIL DO MOTORISTA
  // ==========================================
  async getProfile(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const driver = await prisma.driver.findUnique({
        where: { id: driverId },
        select: {
          id: true,
          fullName: true,
          phone: true,
          status: true,
          vehiclePlate: true,
          vehicleBrand: true,
          vehicleType: true,
          vehicleColor: true,
          documentType: true,
          documentNumber: true,
          profilePicture: true,
          licenseFrontPicture: true,
          licenseBackPicture: true,
          walletBalance: true,
          ratingAverage: true,
          totalRatings: true,
          isOnline: true,
          isAvailable: true,
          orangeNumber: true,
          mtnNumber: true,
          paymentAccountNumber: true,
          createdAt: true
        }
      });

      if (!driver) {
        return res.status(404).json({ success: false, error: 'Motorista não encontrado.' });
      }

      return res.status(200).json({
        success: true,
        driver: {
          ...driver,
          walletBalance: Number(driver.walletBalance || 0),
          ratingAverage: Number(driver.ratingAverage || 5.0)
        }
      });
    } catch (error: any) {
      console.error('❌ [PERFIL MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao buscar perfil.' });
    }
  }

  // ==========================================
  // 💰 EXTRATO E FINANÇAS
  // ==========================================
  async getFinance(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Usuário não autenticado.' });

      const driver = await prisma.driver.findUnique({
        where: { id: driverId },
        select: {
          fullName: true,
          phone: true,
          walletBalance: true,
          orangeNumber: true,
          mtnNumber: true,
          paymentAccountNumber: true
        }
      });

      if (!driver) return res.status(404).json({ success: false, error: 'Motorista não encontrado.' });

      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      const startOfWeek = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);

      const [sysConfig, recentRides, completedRidesAll, transactions] = await Promise.all([
        prisma.systemConfig.findFirst().catch(() => null),
        prisma.ride.findMany({
          where: { driverId, status: { in: ['COMPLETED', 'CANCELLED'] } },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true, createdAt: true, finishedAt: true, originAddress: true, destinationAddress: true,
            paymentMethod: true, priceXof: true, status: true, driverEarnings: true, platformFee: true,
            passenger: { select: { fullName: true, profilePicture: true } },
            ratings: { where: { reviewerType: 'PASSENGER' }, select: { stars: true } }
          }
        }),
        prisma.ride.findMany({
          where: { driverId, status: 'COMPLETED' },
          select: {
            createdAt: true,
            finishedAt: true,
            priceXof: true,
            driverEarnings: true,
            platformFee: true
          }
        }),
        prisma.transaction.findMany({
          where: { driverId },
          orderBy: { createdAt: 'desc' },
          take: 60
        })
      ]);

      let todayEarned = 0, todayGross = 0, todayCommission = 0, todayRides = 0;
      let weeklyEarned = 0, weeklyGross = 0, weeklyCommission = 0, weeklyRides = 0;
      let totalEarned = 0, totalGross = 0, totalCommission = 0;

      for (const r of completedRidesAll) {
        const gross = Number(r.priceXof || 0);
        const net = r.driverEarnings !== null && r.driverEarnings !== undefined
          ? Number(r.driverEarnings)
          : Math.round(gross * 0.85);
        const fee = r.platformFee !== null && r.platformFee !== undefined
          ? Number(r.platformFee)
          : Math.max(0, gross - net);

        totalGross += gross;
        totalEarned += net;
        totalCommission += fee;

        const refDate = r.finishedAt ? new Date(r.finishedAt) : new Date(r.createdAt);
        if (refDate >= startOfToday) {
          todayGross += gross;
          todayEarned += net;
          todayCommission += fee;
          todayRides += 1;
        }
        if (refDate >= startOfWeek) {
          weeklyGross += gross;
          weeklyEarned += net;
          weeklyCommission += fee;
          weeklyRides += 1;
        }
      }

      return res.status(200).json({
        success: true,
        walletBalance: Number(driver.walletBalance || 0),
        todayEarned: Math.round(todayEarned),
        todayGross: Math.round(todayGross),
        todayCommission: Math.round(todayCommission),
        todayRides,
        weeklyEarned: Math.round(weeklyEarned),
        weeklyGross: Math.round(weeklyGross),
        weeklyCommission: Math.round(weeklyCommission),
        weeklyRides,
        totalEarned: Math.round(totalEarned),
        totalGross: Math.round(totalGross),
        totalCommission: Math.round(totalCommission),
        totalRides: completedRidesAll.length,
        mobileMoneyAccount: driver.paymentAccountNumber || driver.phone,
        orangeNumber: driver.orangeNumber,
        mtnNumber: driver.mtnNumber,
        adminOrangeNumber: sysConfig?.adminOrangeNumber || '245957330790',
        adminMtnNumber: sysConfig?.adminMtnNumber || '245960000000',
        adminMerchantCode: (sysConfig as any)?.adminMerchantCode || '72447321',
        companyName: (sysConfig as any)?.companyName || 'NÔ BAI 245',
        history: recentRides.map(r => ({
          ...r,
          priceXof: Number(r.priceXof || 0),
          driverEarnings: Number(r.driverEarnings || 0),
          platformFee: Number(r.platformFee || 0)
        })),
        transactions: transactions.map(t => ({
          ...t,
          amount: Number(t.amount || 0),
          balanceBefore: t.balanceBefore !== null ? Number(t.balanceBefore) : null,
          balanceAfter: t.balanceAfter !== null ? Number(t.balanceAfter) : null,
        }))
      });
    } catch (error: any) {
      console.error('❌ [FINANCEIRO MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao buscar extrato.' });
    }
  }

  // ==========================================
  // 💳 RECARGA AUTOMÁTICA DE CARTEIRA DO MOTORISTA
  // ==========================================
  async rechargeWallet(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) {
        return res.status(401).json({ success: false, error: 'Não autorizado.' });
      }

      const rawAmount = req.body.amount ?? req.body.value;
      const rawPhone = req.body.phone ?? req.body.paymentAccountNumber;
      const rawProvider = req.body.provider ?? req.body.paymentMethod ?? 'ORANGE_MONEY';

      const cleanAmount = Math.round(Number(rawAmount));
      if (isNaN(cleanAmount) || cleanAmount < 100) {
        return res.status(400).json({ success: false, error: 'O valor mínimo de recarga é 100 XOF.' });
      }

      const driver = await prisma.driver.findUnique({
        where: { id: String(driverId) },
        select: { phone: true, orangeNumber: true, mtnNumber: true, paymentAccountNumber: true }
      });

      if (!driver) {
        return res.status(404).json({ success: false, error: 'Motorista não encontrado.' });
      }

      const isMtn = String(rawProvider).toUpperCase().includes('MTN') || String(rawProvider).toUpperCase().includes('TELECEL');
      const fallbackPhone = isMtn
        ? (driver.mtnNumber || driver.paymentAccountNumber || driver.phone)
        : (driver.orangeNumber || driver.paymentAccountNumber || driver.phone);

      const targetPhone = formatPhoneNumber(String(rawPhone || fallbackPhone));
      if (!isValidBissauPhone(targetPhone)) {
        return res.status(400).json({ success: false, error: 'Número Mobile Money inválido para Guiné-Bissau (+245).' });
      }

      const chargeResult = await chargeMobileMoney({
        driverId: String(driverId),
        userType: 'DRIVER',
        phone: targetPhone,
        amount: cleanAmount,
        provider: isMtn ? 'MTN_MOMO' : 'ORANGE_MONEY',
        isWalletRecharge: true
      });

      if (!chargeResult.success) {
        return res.status(400).json({
          success: false,
          error: chargeResult.error || 'PROVIDER_REJECTED',
          message: chargeResult.details || 'Não foi possível iniciar a cobrança na operadora.'
        });
      }

      return res.status(200).json({
        success: true,
        message: !isMtn
          ? 'Autorize o pagamento na janela da Orange Money ou digite seu PIN no telemóvel.'
          : 'Solicitação enviada para seu número Telecel/MTN. Digite seu PIN para confirmar.',
        paymentUrl: chargeResult.paymentUrl || null,
        providerRef: chargeResult.providerRef,
        reference: chargeResult.reference,
        status: chargeResult.status
      });
    } catch (error: any) {
      console.error('❌ [RECARGA MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao iniciar recarga.' });
    }
  }

  // ==========================================
  // 🗑️ EXCLUSÃO DE CONTA
  // ==========================================
  async deleteAccount(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const activeRide = await prisma.ride.findFirst({
        where: {
          driverId,
          status: { in: ['PENDING', 'SEARCHING', 'AWAITING_PAYMENT', 'ACCEPTED', 'QUEUED', 'ARRIVED', 'IN_PROGRESS'] as any },
        },
      });

      if (activeRide) {
        return res.status(400).json({
          success: false,
          error: 'Você possui uma corrida ativa ou em andamento. Finalize ou cancele a corrida antes de encerrar a conta.',
        });
      }

      const driver = await prisma.driver.findUnique({
        where: { id: driverId },
      });

      if (!driver) return res.status(404).json({ success: false, error: 'Motorista não encontrado.' });

      // 🛡️ POLÍTICA ENTERPRISE DE ENCERRAMENTO DE CONTA:
      // Libera EXCLUSIVAMENTE o número de celular para permitir novo cadastro,
      // preservando e bloqueando documento (BI/Passaporte), matrícula/placa do veículo e histórico.
      const stamp = Date.now().toString().slice(-8);
      const rand = Math.floor(10 + Math.random() * 89);
      await prisma.driver.update({
        where: { id: driverId },
        data: {
          phone: `del_d_${stamp}_${rand}`,
          orangeNumber: null,
          mtnNumber: null,
          paymentAccountNumber: null,
          status: 'INACTIVE',
          isOnline: false,
          isAvailable: false,
          currentRideId: null,
          deletedAt: new Date(),
          refreshTokenHash: null,
          otpCodeHash: null,
          otpExpiresAt: null,
          deviceToken: null,
        },
      });

      return res.status(200).json({ success: true, message: 'Sua conta foi excluída e seus dados foram liberados com sucesso.' });
    } catch (error: any) {
      console.error('❌ [EXCLUSÃO DE CONTA MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro ao processar exclusão de conta.' });
    }
  }

  // ==========================================
  // 📱 ATUALIZAR MOBILE MONEY (ORANGE / MTN)
  // ==========================================
  async updatePaymentInfo(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const {
        mobileMoneyProvider,
        paymentProvider,
        provider,
        mobileMoneyNumber,
        paymentAccountNumber,
        orangeNumber,
        mtnNumber
      } = req.body;

      const rawNumber = mobileMoneyNumber || paymentAccountNumber || orangeNumber || mtnNumber;
      if (!rawNumber) {
        return res.status(400).json({ success: false, error: 'Informe o número de telefone do Mobile Money.' });
      }

      let cleanDigits = String(rawNumber).replace(/\D/g, '');
      if (cleanDigits.startsWith('245')) {
        cleanDigits = cleanDigits.substring(3);
      }

      if (cleanDigits.length !== 9) {
        return res.status(400).json({ success: false, error: 'O número deve conter exatamente 9 dígitos (ex: 95XXXXXXX ou 96XXXXXXX).' });
      }

      const formattedPhone = `245${cleanDigits}`;

      const activeProvider = String(mobileMoneyProvider || paymentProvider || provider || '').toUpperCase();
      const isMtn = activeProvider.includes('MTN') || activeProvider.includes('TELECEL');

      await prisma.driver.update({
        where: { id: driverId },
        data: {
          paymentAccountNumber: formattedPhone,
          ...(isMtn ? { mtnNumber: formattedPhone } : { orangeNumber: formattedPhone })
        }
      });

      return res.status(200).json({
        success: true,
        message: 'Informações de pagamento atualizadas com sucesso!',
        paymentAccountNumber: formattedPhone
      });

    } catch (error: any) {
      console.error('❌ [ATUALIZAR PAGAMENTO MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao atualizar informações de pagamento.' });
    }
  }

  // ==========================================
  // 🔔 ATUALIZAR TOKEN DE NOTIFICAÇÃO (PUSH)
  // ==========================================
  async updateDeviceToken(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const { deviceToken } = req.body;
      if (!deviceToken || typeof deviceToken !== 'string') {
        return res.status(400).json({ success: false, error: 'Token de notificação inválido ou ausente.' });
      }

      await prisma.driver.update({
        where: { id: driverId },
        data: { deviceToken: sanitizeText(deviceToken, 255) }
      });

      return res.status(200).json({ success: true, message: 'Token de notificação atualizado com sucesso!' });
    } catch (error: any) {
      console.error('❌ [PUSH TOKEN MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro interno ao salvar token.' });
    }
  }

  // ==========================================
  // ✏️ SOLICITAÇÃO DE ALTERAÇÃO DE DADOS
  // ==========================================
  async requestProfileUpdate(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const { newFullName, newVehiclePlate, newVehicleBrand, newVehicleColor, newDocumentNumber } = req.body;

      const pendingRequest = await prisma.driverChangeRequest.findFirst({
        where: { driverId, status: 'PENDING' }
      });

      if (pendingRequest) {
        return res.status(400).json({ success: false, error: 'Você já possui uma solicitação em análise pela central.' });
      }

      const changeRequest = await prisma.driverChangeRequest.create({
        data: {
          driverId,
          newFullName: sanitizeText(newFullName, 120) || undefined,
          newVehiclePlate: newVehiclePlate ? sanitize(newVehiclePlate) : undefined,
          newVehicleBrand: sanitizeText(newVehicleBrand, 80) || undefined,
          newVehicleColor: sanitizeText(newVehicleColor, 40) || undefined,
          newDocumentNumber: newDocumentNumber ? sanitize(newDocumentNumber) : undefined
        }
      });

      const updIo = getIo();
      if (updIo) {
        const driverInfo = await prisma.driver.findUnique({
          where: { id: driverId },
          select: { fullName: true, vehiclePlate: true },
        }).catch(() => null);
        updIo.to('admin_dashboard').emit('admin:activity_notification', {
          id: `drv-upd-${changeRequest.id}-${Date.now()}`,
          category: 'DRIVER_CHANGE',
          title: 'Alteração de Dados de Motorista',
          message: `${driverInfo?.fullName || 'Motorista'} (${driverInfo?.vehiclePlate || ''}) solicitou revisão cadastral.`,
          route: '/driver-requests',
          severity: 'warning',
          createdAt: new Date().toISOString(),
        });
      }

      return res.status(201).json({ success: true, message: 'Solicitação enviada com sucesso!', changeRequest });
    } catch (error: any) {
      console.error('❌ [SOLICITAÇÃO ALTERAÇÃO MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro ao processar solicitação.' });
    }
  }

  async checkPendingRequest(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const pendingRequest = await prisma.driverChangeRequest.findFirst({
        where: { driverId, status: 'PENDING' }
      });

      return res.status(200).json({ success: true, hasPendingRequest: !!pendingRequest, requestData: pendingRequest });
    } catch (error: any) {
      console.error('❌ [CHECAR PENDÊNCIA MOTORISTA]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro ao checar solicitações.' });
    }
  }

  // ==========================================
  // 🖼️ ATUALIZAR FOTO DE PERFIL
  // ==========================================
  async updateProfilePicture(req: Request, res: Response): Promise<Response> {
    try {
      const driverId = (req as any).user?.id;
      if (!driverId) return res.status(401).json({ success: false, error: 'Não autorizado.' });

      const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
      const file = req.file ||
                   files?.['profilePicture']?.[0] ||
                   files?.['photo']?.[0] ||
                   files?.['file']?.[0] ||
                   files?.['image']?.[0];

      if (!file) {
        return res.status(400).json({ success: false, error: 'Nenhuma imagem foi enviada.' });
      }

      const newProfilePicture = `/uploads/${encodeURIComponent(file.filename)}`;

      await prisma.driver.update({
        where: { id: driverId },
        data: { profilePicture: newProfilePicture }
      });

      return res.status(200).json({
        success: true,
        message: 'Foto atualizada com sucesso',
        profilePicture: newProfilePicture
      });
    } catch (error: any) {
      console.error('❌ [FOTO PERFIL]:', error?.message || error);
      return res.status(500).json({ success: false, error: 'Erro ao processar imagem.' });
    }
  }
}

const driverAuthController = new DriverAuthController();

export const login = (req: Request, res: Response) => driverAuthController.login(req, res);
export const register = (req: Request, res: Response) => driverAuthController.register(req, res);
export const requestRegistrationOtp = (req: Request, res: Response) => driverAuthController.requestRegistrationOtp(req, res);
export const requestForgotPasswordOtp = (req: Request, res: Response) => driverAuthController.requestForgotPasswordOtp(req, res);

export const resetPasswordWithOtp = (req: Request, res: Response) => driverAuthController.resetPasswordWithOtp(req, res);
export const forgotPassword = (req: Request, res: Response) => driverAuthController.forgotPassword(req, res);
export const resetPassword = (req: Request, res: Response) => driverAuthController.resetPassword(req, res);
export const triggerSos = (req: Request, res: Response) => driverAuthController.triggerSos(req, res);
export const refreshToken = (req: Request, res: Response) => driverAuthController.refreshToken(req, res);
export const getProfile = (req: Request, res: Response) => driverAuthController.getProfile(req, res);
export const getFinance = (req: Request, res: Response) => driverAuthController.getFinance(req, res);
export const deleteAccount = (req: Request, res: Response) => driverAuthController.deleteAccount(req, res);
export const updatePaymentInfo = (req: Request, res: Response) => driverAuthController.updatePaymentInfo(req, res);
export const updateDeviceToken = (req: Request, res: Response) => driverAuthController.updateDeviceToken(req, res);
export const requestProfileUpdate = (req: Request, res: Response) => driverAuthController.requestProfileUpdate(req, res);
export const checkPendingRequest = (req: Request, res: Response) => driverAuthController.checkPendingRequest(req, res);
export const updateProfilePicture = (req: Request, res: Response) => driverAuthController.updateProfilePicture(req, res);
