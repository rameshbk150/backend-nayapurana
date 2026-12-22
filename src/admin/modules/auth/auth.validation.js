const { z } = require('zod');

exports.loginSchema = z.object({
  staff_code: z.string().trim().toUpperCase().regex(/^(SA|ADM)-[A-Z0-9]{6,20}$/),
  password: z.string().min(1).max(128),
});

exports.mfaCodeSchema = z.string().regex(/^\d{6}$/);
