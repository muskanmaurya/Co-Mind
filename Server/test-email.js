import dotenv from 'dotenv';
import { createEmailTransport } from './src/services/email.service.js';

dotenv.config();

try {
  const transporter = createEmailTransport();
  console.log('Verifying configured SMTP connection...');
  try {
    await transporter.verify();
    console.log('SMTP connection successful.');
  } finally {
    transporter.close();
  }
} catch (error) {
  console.error('SMTP connection failed:', error.message);
  process.exitCode = 1;
}