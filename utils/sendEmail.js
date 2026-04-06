const nodemailer = require('nodemailer');

/**
 * Email Service - Production-Ready using Nodemailer + Gmail SMTP
 * 
 * Configuration:
 * - Uses Gmail SMTP with App Password (not regular password)
 * - Falls back to Resend API if Gmail is not configured
 * - Sends professional HTML email templates
 * 
 * Environment Variables Required:
 * - GMAIL_USER: Your Gmail address (e.g., yourname@gmail.com)
 * - GMAIL_APP_PASSWORD: Gmail App Password (NOT your regular password)
 *   Generate at: https://myaccount.google.com/apppasswords
 */

// Create reusable transporter using Gmail SMTP
const createTransporter = () => {
    const gmailUser = process.env.GMAIL_USER;
    const gmailAppPassword = process.env.GMAIL_APP_PASSWORD;

    if (gmailUser && gmailAppPassword) {
        // Primary: Gmail SMTP with App Password
        return nodemailer.createTransport({
            service: 'gmail',
            auth: {
                user: gmailUser,
                pass: gmailAppPassword,
            },
        });
    }

    // Fallback: Use Resend SMTP if Gmail not configured
    const resendKey = process.env.RESEND_API_KEY;
    if (resendKey) {
        return nodemailer.createTransport({
            host: 'smtp.resend.com',
            port: 465,
            secure: true,
            auth: {
                user: 'resend',
                pass: resendKey,
            },
        });
    }

    return null;
};

/**
 * Generate a professional HTML email template for OTP
 * @param {string} otpCode - The 6-digit OTP
 * @param {string} name - User's name
 * @param {string} purpose - Purpose of OTP (registration/login/password-reset)
 * @returns {string} HTML email content
 */
const generateOtpEmailTemplate = (otpCode, name = 'User', purpose = 'registration') => {
    // Purpose-specific configurations
    const purposeConfig = {
        'registration': {
            title: 'Welcome to OTIS Temple System! 🛕',
            subtitle: 'Complete your registration with the code below',
            color: '#ff9933',
            icon: '🙏',
        },
        'login': {
            title: 'Login Verification 🔐',
            subtitle: 'Verify your identity to securely sign in',
            color: '#2980b9',
            icon: '🔑',
        },
        'password-reset': {
            title: 'Password Reset Request 🔄',
            subtitle: 'Use the code below to reset your password',
            color: '#e74c3c',
            icon: '🛡️',
        },
    };

    const config = purposeConfig[purpose] || purposeConfig['registration'];

    return `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
    </head>
    <body style="margin: 0; padding: 0; font-family: 'Segoe UI', Arial, sans-serif; background-color: #0f172a;">
        <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
            <!-- Header -->
            <div style="text-align: center; padding: 30px; background: linear-gradient(135deg, #1e293b, #334155); border-radius: 16px 16px 0 0; border: 1px solid rgba(255,255,255,0.1);">
                <div style="font-size: 48px; margin-bottom: 10px;">${config.icon}</div>
                <h1 style="color: #ffffff; font-size: 24px; margin: 0 0 8px 0; font-weight: 700;">${config.title}</h1>
                <p style="color: #94a3b8; font-size: 14px; margin: 0;">${config.subtitle}</p>
            </div>

            <!-- Body -->
            <div style="padding: 40px 30px; background: #1e293b; border-left: 1px solid rgba(255,255,255,0.1); border-right: 1px solid rgba(255,255,255,0.1);">
                <p style="color: #e2e8f0; font-size: 16px; margin: 0 0 8px 0;">Hello <strong>${name}</strong>,</p>
                <p style="color: #94a3b8; font-size: 14px; margin: 0 0 30px 0;">Your One-Time Password (OTP) is:</p>

                <!-- OTP Code Box -->
                <div style="text-align: center; margin: 20px 0 30px;">
                    <div style="display: inline-block; padding: 20px 40px; background: linear-gradient(135deg, ${config.color}22, ${config.color}11); border: 2px solid ${config.color}; border-radius: 12px;">
                        <span style="font-size: 36px; font-weight: 800; letter-spacing: 12px; color: ${config.color}; font-family: 'Courier New', monospace;">${otpCode}</span>
                    </div>
                </div>

                <!-- Warning -->
                <div style="background: rgba(234, 179, 8, 0.1); border: 1px solid rgba(234, 179, 8, 0.3); border-radius: 8px; padding: 16px; margin: 20px 0;">
                    <p style="color: #eab308; font-size: 13px; margin: 0; font-weight: 600;">⚠️ Important Security Notice</p>
                    <ul style="color: #94a3b8; font-size: 13px; margin: 8px 0 0 0; padding-left: 20px;">
                        <li>This code expires in <strong style="color: #f59e0b;">5 minutes</strong></li>
                        <li>Never share this code with anyone</li>
                        <li>OTIS team will never ask for your OTP</li>
                        <li>You have a maximum of <strong>5 attempts</strong> to verify</li>
                    </ul>
                </div>

                <!-- Divider -->
                <div style="border-top: 1px solid rgba(255,255,255,0.1); margin: 30px 0;"></div>

                <p style="color: #64748b; font-size: 13px; margin: 0;">
                    If you did not request this code, please ignore this email or 
                    <a href="#" style="color: ${config.color}; text-decoration: none;">contact support</a>.
                </p>
            </div>

            <!-- Footer -->
            <div style="text-align: center; padding: 20px; background: #0f172a; border-radius: 0 0 16px 16px; border: 1px solid rgba(255,255,255,0.1); border-top: none;">
                <p style="color: #475569; font-size: 12px; margin: 0;">
                    &copy; ${new Date().getFullYear()} OTIS Temple Info System | All rights reserved
                </p>
                <p style="color: #334155; font-size: 11px; margin: 8px 0 0 0;">
                    This is an automated message. Please do not reply.
                </p>
            </div>
        </div>
    </body>
    </html>`;
};

/**
 * Send an email using the configured transporter
 * @param {Object} options - Email options
 * @param {string} options.email - Recipient email address
 * @param {string} options.subject - Email subject
 * @param {string} options.html - HTML content of the email
 * @returns {boolean} Whether the email was sent successfully
 */
const sendEmail = async (options) => {
    try {
        const transporter = createTransporter();

        if (!transporter) {
            console.error('[Email Service] No email provider configured. Set GMAIL_USER + GMAIL_APP_PASSWORD or RESEND_API_KEY in .env');
            return false;
        }

        // Determine sender address
        const fromEmail = process.env.GMAIL_USER || process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
        const fromName = 'OTIS Temple System';

        console.log(`[Email Service] Sending to ${options.email} from ${fromEmail}...`);

        const info = await transporter.sendMail({
            from: `${fromName} <${fromEmail}>`,
            to: options.email,
            subject: options.subject,
            html: options.html,
        });

        console.log(`[Email Service] ✅ Email sent successfully! Message ID: ${info.messageId}`);
        return true;
    } catch (err) {
        console.error(`[Email Service] ❌ Failed to send email: ${err.message}`);
        // Log additional details for debugging
        if (err.code === 'EAUTH') {
            console.error('[Email Service] Authentication failed. Check your GMAIL_APP_PASSWORD.');
            console.error('[Email Service] Generate an App Password at: https://myaccount.google.com/apppasswords');
        }
        return false;
    }
};

module.exports = { sendEmail, generateOtpEmailTemplate };
