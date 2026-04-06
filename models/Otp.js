const mongoose = require('mongoose');

/**
 * OTP Model - Production-Ready
 * 
 * Security features:
 * - OTP is stored as a bcrypt hash (never plain text)
 * - TTL index auto-deletes expired OTPs after 5 minutes
 * - Retry tracking prevents brute-force attempts (max 5 retries)
 * - Rate limiting via lastSentAt prevents spamming
 */
const otpSchema = mongoose.Schema({
    email: {
        type: String,
        required: true,
        index: true,       // Indexed for fast lookups
        lowercase: true,   // Normalize email to lowercase
        trim: true,
    },
    otp: {
        type: String,      // Stored as bcrypt hash - never plain text
        required: true,
    },
    purpose: {
        type: String,
        enum: ['registration', 'login', 'password-reset'],
        default: 'registration',
    },
    retryCount: {
        type: Number,
        default: 0,        // Tracks failed verification attempts
    },
    maxRetries: {
        type: Number,
        default: 5,        // Max allowed failed attempts before lockout
    },
    lastSentAt: {
        type: Date,
        default: Date.now, // Used for rate limiting resend requests
    },
    createdAt: {
        type: Date,
        default: Date.now,
        expires: 300,       // TTL: Auto-delete after 5 minutes (300 seconds)
    },
});

// Compound index for efficient queries
otpSchema.index({ email: 1, purpose: 1 });

const Otp = mongoose.model('Otp', otpSchema);

module.exports = Otp;
