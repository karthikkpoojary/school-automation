import { z } from 'zod';

export const loginSchema = z.object({
  identifier: z.string().min(3, 'Enter email or phone number'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export const registerSchema = z.object({
  fullName: z.string().min(2, 'Enter full name'),
  email: z.string().email('Enter a valid email address'),
  phoneE164: z.string().min(10, 'Enter valid phone number with country code'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(['PARENT', 'STUDENT']),
});

export const otpSchema = z.object({
  identifier: z.string().min(3, 'Enter email or phone'),
  otp: z.string().length(6, 'Enter 6-digit OTP'),
});

export type LoginFormValues = z.infer<typeof loginSchema>;
export type RegisterFormValues = z.infer<typeof registerSchema>;
export type OtpFormValues = z.infer<typeof otpSchema>;
