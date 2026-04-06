const { OpenAI } = require('openai');
const mongoose = require('mongoose');
const Event = require('../models/Event');
const Seva = require('../models/Seva');
const Temple = require('../models/Temple');

// ─────────────────────────────────────────────────────────────────────────────
// Intent Detection Engine
// ─────────────────────────────────────────────────────────────────────────────
const INTENTS = {
    TIMINGS: 'timings',
    SEVAS: 'sevas',
    EVENTS: 'events',
    LOCATION: 'location',
    HISTORY: 'history',
    GENERAL: 'general',
    GREETING: 'greeting',
    HELP: 'help',
    DONATION: 'donation',
    UNKNOWN: 'unknown',
};

const detectIntent = (message) => {
    const msg = message.toLowerCase().trim();

    // Greeting patterns
    if (/^(hi|hello|hey|namaste|namaskaram|namaskar|good\s?(morning|evening|afternoon)|hola)\b/i.test(msg)) {
        return INTENTS.GREETING;
    }

    // Help / what can you do
    if (/\b(help|what can you|what do you|how can you|assist)\b/i.test(msg)) {
        return INTENTS.HELP;
    }

    // Timings
    if (/\b(timing|timings|time|open|close|opening|closing|darshan\s*time|hours|schedule)\b/i.test(msg)) {
        return INTENTS.TIMINGS;
    }

    // Sevas / Poojas
    if (/\b(seva|sevas|pooja|poojas|puja|pujas|archana|abhishekam|kalyanotsavam|homam|special\s*darshan|ticket|book)\b/i.test(msg)) {
        return INTENTS.SEVAS;
    }

    // Events / Festivals
    if (/\b(event|events|festival|festivals|celebration|utsavam|brahmotsavam|upcoming|annual|weekly|daily\s*event)\b/i.test(msg)) {
        return INTENTS.EVENTS;
    }

    // Location
    if (/\b(location|address|where|direction|map|route|how to reach|reach|situated|city|state|district)\b/i.test(msg)) {
        return INTENTS.LOCATION;
    }

    // History
    if (/\b(history|historical|ancient|origin|built|founded|story|legend|mythology)\b/i.test(msg)) {
        return INTENTS.HISTORY;
    }

    // Donation
    if (/\b(donat|donate|donation|fund|contribute|contribution|hundi|annadanam)\b/i.test(msg)) {
        return INTENTS.DONATION;
    }

    // General info ("tell me about", "info about", "details of", just a temple name)
    if (/\b(tell me|about|info|information|details|describe|know|overview|list|show|available|which|what\s+temple|all\s+temple|temples)\b/i.test(msg)) {
        return INTENTS.GENERAL;
    }

    return INTENTS.UNKNOWN;
};

// ─────────────────────────────────────────────────────────────────────────────
// Temple Name Extraction
// ─────────────────────────────────────────────────────────────────────────────
const extractTempleName = (message) => {
    const msg = message.toLowerCase();
    // Remove common query words to isolate the temple name
    const stripped = msg
        .replace(/\b(what|are|is|the|tell|me|about|timings?|timing|sevas?|poojas?|events?|festivals?|info|information|details?|of|for|in|at|temple|temples|mandir|kovil|gudi|location|history|how|can|i|get|book|donate|donation|to|know|please|give|show|list|all|available|upcoming|current|near|nearby|any|some|which|do|does|have|has|there|this|that|our|your|their|my|a|an|and|or|with)\b/gi, '')
        .replace(/[?!.,]/g, '')
        .trim();
    return stripped || null;
};

// ─────────────────────────────────────────────────────────────────────────────
// Database Lookup Helpers
// ─────────────────────────────────────────────────────────────────────────────
const findTempleByName = async (searchTerm) => {
    if (!searchTerm || mongoose.connection.readyState !== 1) return null;
    // Try case-insensitive partial match
    const temple = await Temple.findOne({
        name: { $regex: searchTerm, $options: 'i' }
    }).catch(() => null);
    return temple;
};

const findSevasForTemple = async (templeId) => {
    if (!templeId) return [];
    return await Seva.find({ temple: templeId }).catch(() => []);
};

const findEventsForTemple = async (templeId) => {
    if (!templeId) return [];
    return await Event.find({ temple: templeId }).sort({ date: 1 }).catch(() => []);
};

const getAllTemples = async () => {
    if (mongoose.connection.readyState !== 1) return [];
    return await Temple.find({}).catch(() => []);
};

const getAllSevas = async () => {
    if (mongoose.connection.readyState !== 1) return [];
    return await Seva.find({}).populate('temple', 'name').catch(() => []);
};

const getAllEvents = async () => {
    if (mongoose.connection.readyState !== 1) return [];
    return await Event.find({}).populate('temple', 'name').sort({ date: 1 }).catch(() => []);
};

// ─────────────────────────────────────────────────────────────────────────────
// Response Formatters (Structured per specification)
// ─────────────────────────────────────────────────────────────────────────────
const formatTimingsResponse = (temple) => {
    return `🛕 Temple Name: ${temple.name}\n📍 Location: ${temple.location}\n⏰ Timings: Open daily — Morning: 5:00 AM to 1:00 PM | Evening: 4:00 PM to 9:00 PM\n(Darshan paused briefly during naivedyam offerings)`;
};

const formatSevasResponse = (temple, sevas) => {
    let response = `🛕 Temple Name: ${temple.name}\n\n🙏 Sevas/Poojas Available:\n`;
    if (sevas.length > 0) {
        sevas.forEach((s, i) => {
            response += `  ${i + 1}. ${s.name} — ₹${s.price}${s.duration ? ` (${s.duration})` : ''}\n`;
        });
        response += `\nYou can book sevas through the Seva Booking section on our website.`;
    } else {
        response += `  No sevas currently listed. Please check back soon or contact the temple office.`;
    }
    return response;
};

const formatEventsResponse = (temple, events) => {
    let response = `🛕 Temple Name: ${temple.name}\n\n🎉 Events/Festivals:\n`;
    if (events.length > 0) {
        events.forEach((e, i) => {
            const dateStr = e.date ? new Date(e.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'TBD';
            response += `  ${i + 1}. ${e.name} — ${dateStr}${e.time ? ` at ${e.time}` : ''} [${e.category}]\n`;
        });
        response += `\nVisit the Events page for more details!`;
    } else {
        response += `  No upcoming events currently listed.`;
    }
    return response;
};

const formatLocationResponse = (temple) => {
    let response = `🛕 Temple Name: ${temple.name}\n📍 Location: ${temple.location}`;
    if (temple.coordinates?.lat && temple.coordinates?.lon) {
        response += `\n🗺️ Coordinates: ${temple.coordinates.lat}, ${temple.coordinates.lon}`;
    }
    return response;
};

const formatHistoryResponse = (temple) => {
    return `🛕 Temple Name: ${temple.name}\n\n📜 History:\n${temple.history || 'Historical details are not available at this time.'}`;
};

const formatGeneralResponse = (temple, sevas, events) => {
    let response = `🛕 Temple Name: ${temple.name}\n`;
    response += `📍 Location: ${temple.location}\n`;
    response += `⏰ Timings: Morning 5:00 AM – 1:00 PM | Evening 4:00 PM – 9:00 PM\n\n`;

    response += `📝 Description:\n${temple.description}\n\n`;

    // Sevas
    response += `🙏 Sevas/Poojas:\n`;
    if (sevas.length > 0) {
        sevas.slice(0, 5).forEach((s, i) => {
            response += `  ${i + 1}. ${s.name} — ₹${s.price}\n`;
        });
        if (sevas.length > 5) response += `  ... and ${sevas.length - 5} more\n`;
    } else {
        response += `  Contact the temple office for seva details.\n`;
    }

    // Events
    response += `\n🎉 Events/Festivals:\n`;
    if (events.length > 0) {
        events.slice(0, 3).forEach((e, i) => {
            const dateStr = e.date ? new Date(e.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'TBD';
            response += `  ${i + 1}. ${e.name} — ${dateStr}\n`;
        });
        if (events.length > 3) response += `  ... and ${events.length - 3} more\n`;
    } else {
        response += `  No upcoming events listed.\n`;
    }

    // History snippet
    if (temple.history) {
        const historySnippet = temple.history.length > 200 ? temple.history.substring(0, 200) + '...' : temple.history;
        response += `\n📜 History:\n${historySnippet}`;
    }

    return response;
};

const formatDonationResponse = (temple) => {
    return `🛕 Temple Name: ${temple ? temple.name : 'Our Temple'}\n\n💰 Donations:\nWe deeply appreciate all contributions! Donations support temple maintenance, Nitya Annadanam (free meals), and spiritual services.\n\nYou can donate securely through our Donations page on this website. All major payment methods are accepted.\n\nMay your generosity bring blessings! 🙏`;
};

// ─────────────────────────────────────────────────────────────────────────────
// Fallback responses (when no temple match or DB down)
// ─────────────────────────────────────────────────────────────────────────────
const getFallbackResponse = (intent, templeName) => {
    switch (intent) {
        case INTENTS.TIMINGS:
            return `⏰ General Temple Timings:\nMost temples on our platform are open:\n  Morning: 5:00 AM – 1:00 PM\n  Evening: 4:00 PM – 9:00 PM\n\n${templeName ? `I couldn't find "${templeName}" in our database. ` : ''}Please specify a temple name for exact timings.`;
        case INTENTS.SEVAS:
            return `🙏 To view available sevas and book tickets, please visit the Seva Booking section.\n\n${templeName ? `I couldn't find "${templeName}" in our database. ` : ''}Please specify a temple name for specific seva details.`;
        case INTENTS.EVENTS:
            return `🎉 For upcoming temple events and festivals, please visit our Events page.\n\n${templeName ? `I couldn't find "${templeName}" in our database. ` : ''}Please specify a temple name for specific event details.`;
        case INTENTS.LOCATION:
            return `📍 ${templeName ? `I couldn't find "${templeName}" in our database. ` : ''}Please specify the exact temple name so I can provide location details.`;
        case INTENTS.HISTORY:
            return `📜 ${templeName ? `I couldn't find "${templeName}" in our database. ` : ''}Please specify the exact temple name so I can share its history.`;
        case INTENTS.DONATION:
            return formatDonationResponse(null);
        case INTENTS.GENERAL:
            return `🛕 ${templeName ? `I couldn't find "${templeName}" in our database. ` : ''}Please specify a temple name and I can provide you with its complete details including location, timings, sevas, events, and history.`;
        default:
            return null;
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// List responses (when user asks general without specifying a temple)
// ─────────────────────────────────────────────────────────────────────────────
const formatTempleListResponse = (temples) => {
    if (!temples || temples.length === 0) {
        return `🛕 No temples are currently listed in our database. Please check back later!`;
    }
    let response = `🛕 Temples Available on Our Platform:\n\n`;
    temples.forEach((t, i) => {
        response += `  ${i + 1}. ${t.name} — ${t.location}\n`;
    });
    response += `\nAsk me about any specific temple for detailed information! For example: "Tell me about [temple name]"`;
    return response;
};

// ─────────────────────────────────────────────────────────────────────────────
// Main Chat Response Generator
// ─────────────────────────────────────────────────────────────────────────────
const generateChatResponse = async (userMessage) => {
    const apiKey = process.env.OPENAI_API_KEY;
    const intent = detectIntent(userMessage);
    const extractedName = extractTempleName(userMessage);

    // ── Handle non-temple-specific intents ──────────────────────────────────
    if (intent === INTENTS.GREETING) {
        return `Namaskaram! 🙏 Welcome to the Temple Information Assistant.\n\nI can help you with:\n  🛕 Temple details & history\n  ⏰ Darshan timings\n  🙏 Sevas & Poojas info\n  🎉 Festivals & events\n  📍 Location & directions\n  💰 Donation information\n\nPlease ask me about any temple!`;
    }

    if (intent === INTENTS.HELP) {
        return `🙏 I'm your Temple Information Assistant! Here's what I can help you with:\n\n  🛕 "Tell me about [temple name]" — Full details\n  ⏰ "[temple name] timings" — Opening/closing hours\n  🙏 "[temple name] sevas" — Available poojas & sevas\n  🎉 "[temple name] events" — Upcoming festivals\n  📍 "[temple name] location" — Address & directions\n  📜 "[temple name] history" — Temple history\n  💰 "How to donate" — Donation info\n\nTip: You can also ask general questions like "What temples are available?"`;
    }

    // ── Try OpenAI-enhanced mode first ───────────────────────────────────────
    const useOpenAI = apiKey && apiKey !== 'dummy_key' && apiKey.trim() !== '' && !apiKey.includes('your-actual');

    // ── Database-driven responses ───────────────────────────────────────────
    try {
        const dbConnected = mongoose.connection.readyState === 1;

        // If asking about all temples / no specific temple name
        if (dbConnected && (intent === INTENTS.GENERAL || intent === INTENTS.UNKNOWN) && !extractedName) {
            const temples = await getAllTemples();
            if (temples.length > 0) return formatTempleListResponse(temples);
        }

        if (dbConnected && intent === INTENTS.SEVAS && !extractedName) {
            const sevas = await getAllSevas();
            if (sevas.length > 0) {
                let response = `🙏 All Available Sevas:\n\n`;
                sevas.forEach((s, i) => {
                    const templeName = s.temple?.name || 'Unknown Temple';
                    response += `  ${i + 1}. ${s.name} — ₹${s.price} (${templeName})\n`;
                });
                response += `\nBook your seva through the Seva Booking page!`;
                return response;
            }
        }

        if (dbConnected && intent === INTENTS.EVENTS && !extractedName) {
            const events = await getAllEvents();
            if (events.length > 0) {
                let response = `🎉 Upcoming Events:\n\n`;
                events.slice(0, 8).forEach((e, i) => {
                    const templeName = e.temple?.name || 'Unknown Temple';
                    const dateStr = e.date ? new Date(e.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'TBD';
                    response += `  ${i + 1}. ${e.name} — ${dateStr} (${templeName})\n`;
                });
                response += `\nVisit the Events page for full details!`;
                return response;
            }
        }

        // ── Temple-specific queries ─────────────────────────────────────────
        let temple = null;
        if (dbConnected && extractedName) {
            temple = await findTempleByName(extractedName);
        }

        if (temple) {
            switch (intent) {
                case INTENTS.TIMINGS:
                    return formatTimingsResponse(temple);

                case INTENTS.SEVAS: {
                    const sevas = await findSevasForTemple(temple._id);
                    return formatSevasResponse(temple, sevas);
                }

                case INTENTS.EVENTS: {
                    const events = await findEventsForTemple(temple._id);
                    return formatEventsResponse(temple, events);
                }

                case INTENTS.LOCATION:
                    return formatLocationResponse(temple);

                case INTENTS.HISTORY:
                    return formatHistoryResponse(temple);

                case INTENTS.DONATION:
                    return formatDonationResponse(temple);

                case INTENTS.GENERAL:
                case INTENTS.UNKNOWN:
                default: {
                    const sevas = await findSevasForTemple(temple._id);
                    const events = await findEventsForTemple(temple._id);
                    return formatGeneralResponse(temple, sevas, events);
                }
            }
        }

        // ── OpenAI Enhanced fallback ────────────────────────────────────────
        if (useOpenAI) {
            try {
                const openai = new OpenAI({ apiKey });
                let contextText = '';

                if (dbConnected) {
                    const temples = await getAllTemples();
                    if (temples.length > 0) {
                        contextText += 'Available temples in our database: ' + temples.map(t => `${t.name} (${t.location})`).join(', ') + '. ';
                    }
                }

                const systemPrompt = `You are an intelligent Temple Information Assistant designed to provide accurate, clear, and helpful information about temples.

Your responsibilities include:
- Providing temple details
- Giving timings (opening/closing, darshan)
- Explaining sevas/poojas
- Sharing festivals/events
- Giving location and history

Core Rules:
- Answer ONLY what the user asks. Do NOT provide extra information unless requested.
- Keep responses short, clear, and respectful.
- Avoid false or assumed data.
- If a user asks something unrelated to temples, politely redirect them to temple topics.
- Use emojis sparingly for visual clarity (🛕 ⏰ 🙏 🎉 📍 📜 💰).

Dynamic database context: ${contextText}`;

                const completion = await openai.chat.completions.create({
                    model: "gpt-3.5-turbo",
                    messages: [
                        { role: "system", content: systemPrompt },
                        { role: "user", content: userMessage }
                    ],
                    max_tokens: 250,
                    temperature: 0.6,
                });

                return completion.choices[0].message.content;
            } catch (aiError) {
                console.error('OpenAI API Error:', aiError.message);
                // Fall through to local fallback
            }
        }

        // ── Local Fallback (no DB match, no OpenAI) ────────────────────────
        if (intent === INTENTS.DONATION) {
            return formatDonationResponse(null);
        }

        const fallback = getFallbackResponse(intent, extractedName);
        if (fallback) return fallback;

        // Ultimate fallback
        return `Namaskaram! 🙏 I'm your Temple Information Assistant.\n\nI can help you with temple timings, sevas, events, location, history, and donations.\n\nPlease ask me about a specific temple — for example:\n  • "Tell me about Tirumala temple"\n  • "What are the sevas at [temple name]?"\n  • "Upcoming events"`;

    } catch (error) {
        console.error('Error in chat service:', error.message);
        return `I apologize, but I'm currently having trouble processing your request. 🙏\nPlease try again or contact the temple office directly.`;
    }
};

module.exports = { generateChatResponse };
