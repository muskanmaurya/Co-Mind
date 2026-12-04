import dotenv from 'dotenv';
import { verifyEmailConnection } from './src/services/email.service.js';

dotenv.config();

try {
  console.log('Verifying configured email transport...');
  const result = await verifyEmailConnection();
  if (result?.transport === 'gmail-api') {
    console.log('Gmail OAuth token exchange successful. Send a test invitation to verify Gmail send permission.');
  } else {
    console.log('SMTP connection successful.');
  }
} catch (error) {
  console.error('Email transport connection failed:', error.message);
  process.exitCode = 1;
}