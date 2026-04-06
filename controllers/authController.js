const User = require('../models/User');
const Otp = require('../models/Otp');
const { sendEmail, generateOtpEmailTemplate } = require('../utils/sendEmail');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// ============================================================
// UTILITY FUNCTIONS
// ============================================================

/**
 * Generate a JWT token for authenticated users
 * @param {string} id - User's MongoDB _id
 * @returns {string} Signed JWT token (valid for 30 days)
 */
const generateToken = (id) => {
    return jwt.sign({ id }, process.env.JWT_SECRET, {
        expiresIn: '30d',
    });
};

/**
 * Generate a cryptographically secure 6-digit OTP
 * Uses crypto.randomInt for better randomness than Math.random
 * @returns {string} 6-digit OTP string
 */
const generateOtp = () => {
    return crypto.randomInt(100000, 999999).toString();
};

/**
 * Hash an OTP using bcrypt for secure storage
 * @param {string} otp - Plain text OTP
 * @returns {string} Bcrypt hash of the OTP
 */
const hashOtp = async (otp) => {
    const salt = await bcrypt.genSalt(10);
    return bcrypt.hash(otp, salt);
};

/**
 * Verify an OTP against its bcrypt hash
 * @param {string} plainOtp - Plain text OTP from user input
 * @param {string} hashedOtp - Stored bcrypt hash
 * @returns {boolean} Whether the OTP matches
 */
const verifyOtpHash = async (plainOtp, hashedOtp) => {
    return bcrypt.compare(plainOtp, hashedOtp);
};

/**
 * Validate email format
 * @param {string} email - Email address to validate
 * @returns {boolean} Whether the email format is valid
 */
const isValidEmail = (email) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
};

// Rate limit: minimum seconds between OTP resend requests
const OTP_RESEND_COOLDOWN_SECONDS = 60;

// ============================================================
// CONTROLLER: SEND OTP (for Registration)
// ============================================================
const sendOtpController = async (req, res) => {
    const { email, name, purpose = 'registration' } = req.body;

    try {
        // ── Validation ──
        if (!email) {
            return res.status(400).json({ message: 'Email is required' });
        }
        if (!isValidEmail(email)) {
            return res.status(400).json({ message: 'Invalid email format' });
        }

        // ── Check if user already exists (for registration only) ──
        if (purpose === 'registration') {
            const userExists = await User.findOne({ email: email.toLowerCase() });
            if (userExists) {
                return res.status(400).json({ message: 'User already exists with this email' });
            }
        }

        // ── Rate Limiting: Prevent OTP spam ──
        const existingOtp = await Otp.findOne({ email: email.toLowerCase(), purpose });
        if (existingOtp) {
            const timeSinceLastSent = (Date.now() - existingOtp.lastSentAt) / 1000;
            if (timeSinceLastSent < OTP_RESEND_COOLDOWN_SECONDS) {
                const waitTime = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - timeSinceLastSent);
                return res.status(429).json({
                    message: `Please wait ${waitTime} seconds before requesting a new OTP`,
                    retryAfter: waitTime,
                });
            }
        }

        // ── Generate & Hash OTP ──
        const otpCode = generateOtp();
        const hashedOtp = await hashOtp(otpCode);

        // ── Store hashed OTP in database (upsert to prevent duplicates) ──
        await Otp.findOneAndUpdate(
            { email: email.toLowerCase(), purpose },
            {
                otp: hashedOtp,
                retryCount: 0,        // Reset retries on new OTP
                lastSentAt: Date.now(),
                createdAt: Date.now(), // Reset TTL timer
            },
            { upsert: true, new: true }
        );

        // ── Send professional HTML email with OTP ──
        const htmlTemplate = generateOtpEmailTemplate(otpCode, name || 'User', purpose);
        const subjectMap = {
            'registration': '🛕 Your Registration OTP - OTIS Temple System',
            'login': '🔐 Your Login OTP - OTIS Temple System',
            'password-reset': '🔄 Password Reset OTP - OTIS Temple System',
        };

        const emailSent = await sendEmail({
            email: email.toLowerCase(),
            subject: subjectMap[purpose] || subjectMap['registration'],
            html: htmlTemplate,
        });

        if (emailSent) {
            console.log(`[Auth] OTP sent to ${email} for ${purpose}`);
            return res.status(200).json({
                success: true,
                message: 'OTP sent successfully! Check your email.',
                expiresIn: '5 minutes',
            });
        } else {
            return res.status(500).json({
                success: false,
                message: 'Failed to send OTP email. Please try again later.',
            });
        }
    } catch (error) {
        console.error(`[Auth] Error in sendOtp: ${error.message}`);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

// ============================================================
// CONTROLLER: VERIFY OTP
// ============================================================
const verifyOtp = async (req, res) => {
    const { email, otp, purpose = 'registration' } = req.body;

    try {
        // ── Validation ──
        if (!email || !otp) {
            return res.status(400).json({ message: 'Email and OTP are required' });
        }
        if (!/^\d{6}$/.test(otp)) {
            return res.status(400).json({ message: 'OTP must be a 6-digit number' });
        }

        // ── Find OTP record ──
        const otpRecord = await Otp.findOne({ email: email.toLowerCase(), purpose });
        if (!otpRecord) {
            return res.status(400).json({ message: 'OTP expired or not found. Please request a new one.' });
        }

        // ── Check retry limit (prevent brute-force) ──
        if (otpRecord.retryCount >= otpRecord.maxRetries) {
            // Delete the OTP to force a new request
            await Otp.deleteOne({ _id: otpRecord._id });
            return res.status(429).json({
                message: 'Too many failed attempts. Please request a new OTP.',
                locked: true,
            });
        }

        // ── Verify OTP hash ──
        const isMatch = await verifyOtpHash(otp, otpRecord.otp);
        if (!isMatch) {
            // Increment retry count
            otpRecord.retryCount += 1;
            await otpRecord.save();

            const attemptsLeft = otpRecord.maxRetries - otpRecord.retryCount;
            return res.status(400).json({
                message: `Invalid OTP. ${attemptsLeft} attempt(s) remaining.`,
                attemptsLeft,
            });
        }

        // ── OTP verified successfully ──
        console.log(`[Auth] OTP verified for ${email} (${purpose})`);
        return res.status(200).json({
            success: true,
            message: 'OTP verified successfully',
        });
    } catch (error) {
        console.error(`[Auth] Error in verifyOtp: ${error.message}`);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

// ============================================================
// CONTROLLER: REGISTER (with OTP verification)
// ============================================================
const register = async (req, res) => {
    const { name, email, password, mobile, otp } = req.body;

    try {
        // ── Password validation ──
        const { isValid, errors } = require('../utils/passwordValidator')(password);
        if (!isValid) {
            return res.status(400).json({ message: errors.join(', ') });
        }

        // ── Required fields ──
        if (!otp) {
            return res.status(400).json({ message: 'OTP is required for registration' });
        }
        if (!email || !name || !mobile) {
            return res.status(400).json({ message: 'All fields are required' });
        }

        // ── Check if user already exists ──
        const userExists = await User.findOne({ email: email.toLowerCase() });
        if (userExists) {
            return res.status(400).json({ message: 'User already exists' });
        }

        // ── Verify OTP (using bcrypt comparison) ──
        const otpRecord = await Otp.findOne({ email: email.toLowerCase(), purpose: 'registration' });
        if (!otpRecord) {
            return res.status(400).json({ message: 'OTP expired or not found. Please request a new one.' });
        }

        // Check retry limit
        if (otpRecord.retryCount >= otpRecord.maxRetries) {
            await Otp.deleteOne({ _id: otpRecord._id });
            return res.status(429).json({ message: 'Too many failed attempts. Please request a new OTP.' });
        }

        // Verify OTP hash
        const isOtpValid = await verifyOtpHash(otp, otpRecord.otp);
        if (!isOtpValid) {
            otpRecord.retryCount += 1;
            await otpRecord.save();
            const attemptsLeft = otpRecord.maxRetries - otpRecord.retryCount;
            return res.status(400).json({
                message: `Invalid OTP. ${attemptsLeft} attempt(s) remaining.`,
                attemptsLeft,
            });
        }

        // ── Create user with hashed password ──
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const user = await User.create({
            name,
            email: email.toLowerCase(),
            mobile,
            password: hashedPassword,
        });

        if (user) {
            // Delete OTP after successful registration
            await Otp.deleteOne({ email: email.toLowerCase(), purpose: 'registration' });

            console.log(`[Auth] New user registered: ${email}`);

            // Return user data with JWT token
            return res.status(201).json({
                _id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                isTwoStepVerificationEnabled: user.isTwoStepVerificationEnabled,
                token: generateToken(user._id),
            });
        } else {
            return res.status(400).json({ message: 'Invalid user data' });
        }
    } catch (error) {
        console.error(`[Auth] Error in register: ${error.message}`);
        return res.status(500).json({ message: error.message });
    }
};

// ============================================================
// CONTROLLER: LOGIN (with optional 2FA OTP)
// ============================================================
const login = async (req, res) => {
    const { email, password, otp } = req.body;

    try {
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const user = await User.findOne({ email: email.toLowerCase() });

        if (user && (await bcrypt.compare(password, user.password))) {

            // ── If 2SV is not enabled, grant token directly ──
            if (!user.isTwoStepVerificationEnabled) {
                return res.json({
                    _id: user._id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    isTwoStepVerificationEnabled: user.isTwoStepVerificationEnabled,
                    token: generateToken(user._id),
                });
            }

            // ── If OTP is not provided, generate and send it ──
            if (!otp) {
                const otpCode = generateOtp();
                const hashedOtp = await hashOtp(otpCode);

                await Otp.findOneAndUpdate(
                    { email: email.toLowerCase(), purpose: 'login' },
                    {
                        otp: hashedOtp,
                        retryCount: 0,
                        lastSentAt: Date.now(),
                        createdAt: Date.now(),
                    },
                    { upsert: true, new: true }
                );

                const htmlTemplate = generateOtpEmailTemplate(otpCode, user.name, 'login');
                const emailSent = await sendEmail({
                    email: email.toLowerCase(),
                    subject: '🔐 Your Login OTP - OTIS Temple System',
                    html: htmlTemplate,
                });

                if (emailSent) {
                    return res.status(200).json({ requiresOtp: true, message: 'OTP sent to your email' });
                } else {
                    return res.status(500).json({ message: 'Error sending OTP email' });
                }
            }

            // ── Verify OTP for 2FA login ──
            if (!/^\d{6}$/.test(otp)) {
                return res.status(400).json({ message: 'OTP must be a 6-digit number' });
            }

            const otpRecord = await Otp.findOne({ email: email.toLowerCase(), purpose: 'login' });
            if (!otpRecord) {
                return res.status(400).json({ message: 'OTP expired. Please try logging in again.' });
            }

            if (otpRecord.retryCount >= otpRecord.maxRetries) {
                await Otp.deleteOne({ _id: otpRecord._id });
                return res.status(429).json({ message: 'Too many failed attempts. Please try again.' });
            }

            const isOtpValid = await verifyOtpHash(otp, otpRecord.otp);
            if (!isOtpValid) {
                otpRecord.retryCount += 1;
                await otpRecord.save();
                const attemptsLeft = otpRecord.maxRetries - otpRecord.retryCount;
                return res.status(400).json({
                    message: `Invalid OTP. ${attemptsLeft} attempt(s) remaining.`,
                    attemptsLeft,
                });
            }

            // Cleanup OTP after successful verification
            await Otp.deleteOne({ email: email.toLowerCase(), purpose: 'login' });

            return res.status(200).json({
                _id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                isTwoStepVerificationEnabled: user.isTwoStepVerificationEnabled,
                token: generateToken(user._id),
            });
        } else {
            return res.status(401).json({ message: 'Invalid email or password' });
        }
    } catch (error) {
        console.error(`[Auth] Error in login: ${error.message}`);
        return res.status(500).json({ message: error.message });
    }
};

// ============================================================
// CONTROLLER: FORGOT PASSWORD
// ============================================================
const forgotPassword = async (req, res) => {
    const { email } = req.body;

    try {
        if (!email || !isValidEmail(email)) {
            return res.status(400).json({ message: 'Valid email is required' });
        }

        const user = await User.findOne({ email: email.toLowerCase() });
        if (!user) {
            // Don't reveal if email exists (security best practice)
            return res.status(200).json({ message: 'If the email exists, a reset OTP has been sent.' });
        }

        // Rate limiting check
        const existingOtp = await Otp.findOne({ email: email.toLowerCase(), purpose: 'password-reset' });
        if (existingOtp) {
            const timeSinceLastSent = (Date.now() - existingOtp.lastSentAt) / 1000;
            if (timeSinceLastSent < OTP_RESEND_COOLDOWN_SECONDS) {
                const waitTime = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - timeSinceLastSent);
                return res.status(429).json({
                    message: `Please wait ${waitTime} seconds before requesting a new OTP`,
                    retryAfter: waitTime,
                });
            }
        }

        const otpCode = generateOtp();
        const hashedOtp = await hashOtp(otpCode);

        await Otp.findOneAndUpdate(
            { email: email.toLowerCase(), purpose: 'password-reset' },
            {
                otp: hashedOtp,
                retryCount: 0,
                lastSentAt: Date.now(),
                createdAt: Date.now(),
            },
            { upsert: true, new: true }
        );

        const htmlTemplate = generateOtpEmailTemplate(otpCode, user.name, 'password-reset');
        const emailSent = await sendEmail({
            email: email.toLowerCase(),
            subject: '🔄 Password Reset OTP - OTIS Temple System',
            html: htmlTemplate,
        });

        if (emailSent) {
            return res.status(200).json({ message: 'Password reset OTP sent to your email' });
        } else {
            return res.status(500).json({ message: 'Error sending OTP email' });
        }
    } catch (error) {
        console.error(`[Auth] Error in forgotPassword: ${error.message}`);
        return res.status(500).json({ message: error.message });
    }
};

// ============================================================
// CONTROLLER: RESET PASSWORD
// ============================================================
const resetPassword = async (req, res) => {
    const { email, otp, newPassword } = req.body;

    try {
        // ── Validate password ──
        const { isValid, errors } = require('../utils/passwordValidator')(newPassword);
        if (!isValid) {
            return res.status(400).json({ message: errors.join(', ') });
        }

        if (!otp || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({ message: 'Valid 6-digit OTP is required' });
        }

        // ── Find and verify OTP ──
        const otpRecord = await Otp.findOne({ email: email.toLowerCase(), purpose: 'password-reset' });
        if (!otpRecord) {
            return res.status(400).json({ message: 'OTP expired or not found. Please request a new one.' });
        }

        if (otpRecord.retryCount >= otpRecord.maxRetries) {
            await Otp.deleteOne({ _id: otpRecord._id });
            return res.status(429).json({ message: 'Too many failed attempts. Please request a new OTP.' });
        }

        const isOtpValid = await verifyOtpHash(otp, otpRecord.otp);
        if (!isOtpValid) {
            otpRecord.retryCount += 1;
            await otpRecord.save();
            const attemptsLeft = otpRecord.maxRetries - otpRecord.retryCount;
            return res.status(400).json({
                message: `Invalid OTP. ${attemptsLeft} attempt(s) remaining.`,
                attemptsLeft,
            });
        }

        // ── Update password ──
        const user = await User.findOne({ email: email.toLowerCase() });
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(newPassword, salt);
        await user.save();

        // Delete OTP after successful reset
        await Otp.deleteOne({ email: email.toLowerCase(), purpose: 'password-reset' });

        console.log(`[Auth] Password reset successful for ${email}`);
        return res.status(200).json({
            message: 'Password has been reset successfully',
            token: generateToken(user._id), // Bonus: auto-login after reset
        });
    } catch (error) {
        console.error(`[Auth] Error in resetPassword: ${error.message}`);
        return res.status(500).json({ message: error.message });
    }
};

// ============================================================
// EXPORTS
// ============================================================
module.exports = {
    register,
    login,
    sendOtp: sendOtpController,
    forgotPassword,
    verifyOtp,
    resetPassword,
};
