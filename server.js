require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const crypto = require('crypto');
const path = require('path');

const app = express();

app.use(cors({
    origin: process.env.ALLOWED_ORIGINS?.split(',') || '*',
    credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '../HTML')));

app.use((req, res, next) => {
    console.log(`\n[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
});

// Validate required environment variables
const REQUIRED_ENV_VARS = ['MERCHANT_ID', 'API_USERNAME', 'API_PASSWORD', 'GATEWAY_BASE_URL'];
const missing = REQUIRED_ENV_VARS.filter(key => !process.env[key]);
if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    console.error('Please create a .env file based on .env.example');
    process.exit(1);
}

const CONFIG = {
    MERCHANT_ID: process.env.MERCHANT_ID,
    API_USERNAME: process.env.API_USERNAME,
    API_PASSWORD: process.env.API_PASSWORD,
    GATEWAY_BASE_URL: process.env.GATEWAY_BASE_URL,
    API_VERSION: process.env.API_VERSION || '100',
    PORT: process.env.PORT || 3005,
    DEFAULT_CURRENCY: process.env.DEFAULT_CURRENCY || 'USD'
};

function getAuthHeader() {
    const credentials = `${CONFIG.API_USERNAME}:${CONFIG.API_PASSWORD}`;
    return `Basic ${Buffer.from(credentials).toString('base64')}`;
}

function generateHexId(bytes = 16) {
    return crypto.randomBytes(bytes).toString('hex');
}

async function gatewayRequest(method, endpoint, data = null, retries = 3) {
    const url = `${CONFIG.GATEWAY_BASE_URL}/api/rest/version/${CONFIG.API_VERSION}${endpoint}`;
    
    const config = {
        method,
        url,
        headers: {
            'Content-Type': 'application/json;charset=UTF-8',
            'Authorization': getAuthHeader(),
            'Accept': 'application/json'
        },
        timeout: 30000
    };
    
    if (data && (method === 'POST' || method === 'PUT')) {
        config.data = data;
    }
    
    let lastError;
    
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            console.log(`\n[Gateway Request] ${method} ${url} (Attempt ${attempt}/${retries})`);
            if (data && process.env.LOG_LEVEL === 'debug') {
                console.log('[Request Data]', JSON.stringify(data, null, 2));
            }
            
            const response = await axios(config);
            
            if (process.env.LOG_LEVEL === 'debug') {
                console.log('[Gateway Response]', JSON.stringify(response.data, null, 2));
            }
            
            return response;
            
        } catch (error) {
            lastError = error;
            
            const status = error.response?.status;
            const isRetryable = status >= 500 || error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
            
            console.log(`[Gateway Error] Attempt ${attempt}/${retries}:`, {
                status: status || error.code,
                data: error.response?.data
            });
            
            if (isRetryable && attempt < retries) {
                const delay = Math.min(1000 * Math.pow(2, attempt - 1), 5000);
                console.log(`⏳ Retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
                continue;
            }
            
            throw error;
        }
    }
    
    throw lastError;
}

function sendErrorResponse(res, statusCode, message, details = null) {
    console.log(`[Error Response] ${statusCode}: ${message}`);
    
    const errorResponse = {
        success: false,
        error: message,
        timestamp: new Date().toISOString()
    };
    
    if (details) {
        errorResponse.details = details;
    }
    
    res.status(statusCode).json(errorResponse);
}


app.get('/health', (req, res) => {
    res.json({
        success: true,
        status: 'healthy',
        environment: process.env.NODE_ENV || 'development',
        timestamp: new Date().toISOString()
    });
});

app.post('/create-session', async (req, res) => {
    try {
        console.log('\n========================================');
        console.log('CREATE SESSION');
        console.log('========================================');
        
        const endpoint = `/merchant/${CONFIG.MERCHANT_ID}/session`;
        const response = await gatewayRequest('POST', endpoint);
        
        const sessionData = response.data;
        console.log('✅ Session created:', sessionData.session.id);
        
        res.json({
            success: true,
            sessionId: sessionData.session.id,
            apiVersion: CONFIG.API_VERSION,
            merchantId: CONFIG.MERCHANT_ID,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        const errorData = error.response?.data;
        sendErrorResponse(
            res,
            error.response?.status || 500,
            'Failed to create session',
            errorData
        );
    }
});


app.put('/update-session', async (req, res) => {
    try {
        console.log('\n========================================');
        console.log('UPDATE SESSION (PAYER_APP - Native SDK 3DS)');
        console.log('========================================');

        const { sessionId, amount, currency, reference } = req.body;

        if (!sessionId) {
            return sendErrorResponse(res, 400, 'sessionId is required');
        }
        if (!amount) {
            return sendErrorResponse(res, 400, 'amount is required');
        }

        const orderAmount = parseFloat(amount);
        const orderCurrency = currency || CONFIG.DEFAULT_CURRENCY;
        const orderId = crypto.randomBytes(16).toString('hex');

        console.log('Session ID:', sessionId);
        console.log('Order ID:', orderId);
        console.log('Amount:', orderAmount);
        console.log('Currency:', orderCurrency);
        console.log('Channel: PAYER_APP (Native SDK handles 3DS challenge)');

        const updateSessionData = {
            authentication: {
                acceptVersions: '3DS1,3DS2',
                channel: 'PAYER_APP',  // Native SDK handles 3DS challenge
                purpose: 'PAYMENT_TRANSACTION'
            },
            order: {
                id: orderId,
                amount: orderAmount,
                currency: orderCurrency,
                reference: reference || 'iOS App Payment'
            }
        };

        const endpoint = `/merchant/${CONFIG.MERCHANT_ID}/session/${sessionId}`;
        const response = await gatewayRequest('PUT', endpoint, updateSessionData);

        console.log('✅ Session updated');
        console.log('   Card entry: session.js hosted fields (WKWebView)');
        console.log('   3DS auth: Native SDK (PAYER_APP channel)');

        res.json({
            success: true,
            sessionId: sessionId,
            orderId: orderId,
            amount: orderAmount.toFixed(2),
            currency: orderCurrency,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        const errorData = error.response?.data;
        sendErrorResponse(
            res,
            error.response?.status || 500,
            'Failed to update session',
            errorData
        );
    }
});

app.get('/order/:orderId', async (req, res) => {
    try {
        console.log('\n========================================');
        console.log('GET ORDER DETAILS');
        console.log('========================================');
        
        const { orderId } = req.params;
        
        if (!orderId) {
            return sendErrorResponse(res, 400, 'orderId is required');
        }
        
        console.log('Order ID:', orderId);
        
        const endpoint = `/merchant/${CONFIG.MERCHANT_ID}/order/${orderId}`;
        const response = await gatewayRequest('GET', endpoint);
        
        console.log('✅ Order details retrieved');
        console.log('  Order Status:', response.data.status);
        console.log('  Auth Status:', response.data.authenticationStatus);
        
        res.json({
            success: true,
            order: response.data,
            timestamp: new Date().toISOString()
        });
        
    } catch (error) {
        const errorData = error.response?.data;
        sendErrorResponse(
            res,
            error.response?.status || 500,
            'Failed to retrieve order details',
            errorData
        );
    }
});

app.put('/payment', async (req, res) => {
    try {
        console.log('\n========================================');
        console.log('PROCESS PAYMENT');
        console.log('========================================');

        const { sessionId, orderId } = req.body;
        // The iOS app sends:
        //   "TransactionId" — a new unique ID for the authorize/pay transaction
        //   "authentication.transactionId" — the ID used during 3DS authentication
        const paymentTransactionId = req.body.TransactionId || generateHexId(8);
        const authTransactionId = req.body['authentication.transactionId'] || req.body.authTransactionId;

        if (!sessionId) {
            return sendErrorResponse(res, 400, 'sessionId is required');
        }
        if (!orderId) {
            return sendErrorResponse(res, 400, 'orderId is required');
        }
        console.log('Session ID:', sessionId);
        console.log('Order ID:', orderId);
        console.log('Auth Transaction ID (from SDK):', authTransactionId || 'NONE (dev bypass)');
        console.log('Payment Transaction ID:', paymentTransactionId);

        // Build payment data
        // Per Mastercard docs: authentication.transactionId links to the stored 3DS results.
        // If 3DS was bypassed in dev/MTF (e.g., signedContent error), we omit the
        // authentication block entirely to allow payment without completed 3DS.
        const paymentData = {
            apiOperation: 'PAY',
            accountFunding: {
                purpose: 'OTHER',
                purposeOfPayment: 'ISOTHR',
                senderType: 'PERSON',
                senderIsRecipient: 'true',
                recipient: {
                    account: {
                        identifierType: 'STORED_VALUE_WALLET_USER_ID',
                        identifier: '[123456A]'
                    },
                    firstName: 'MIKHAIL',
                    middleName: 'SERGEEVICH',
                    lastName: 'SAVIN',
                    identification: {
                        country: 'SRB',
                        type: 'PHONE_NUMBER',
                        value: '[12345]'
                    },
                    address: {
                        street: '[123 Street]',
                        street2: '28',
                        city: 'Belgrade',
                        postCodeZip: '11080',
                        stateProvinceCode: 'SRB',
                        country: 'SRB'
                    }
                }
            },
            sourceOfFunds: {
                type: 'CARD'
            },
            session: {
                id: sessionId
            },
            transaction: {
                reference: 'iOS App Payment'
            }
        };

        // Only include authentication if a valid transactionId was provided
        if (authTransactionId) {
            paymentData.authentication = {
                transactionId: authTransactionId
            };
        }

        console.log('Payment Data:', JSON.stringify(paymentData, null, 2));

        const endpoint = `/merchant/${CONFIG.MERCHANT_ID}/order/${orderId}/transaction/${paymentTransactionId}`;
        const response = await gatewayRequest('PUT', endpoint, paymentData);

        const result = response.data;

        console.log('✅ Payment processed successfully');
        console.log('Result:', result.result);

        res.json({
            success: true,
            orderId: result.order.id,
            orderStatus: result.order.status,
            transactionId: paymentTransactionId,
            amount: result.order.amount,
            currency: result.order.currency,
            gatewayCode: result.response.gatewayCode,
            gatewayRecommendation: result.response.gatewayRecommendation,
            result: result.result,
            authenticationStatus: result.order.authenticationStatus,
            timestamp: new Date().toISOString()
        });

    } catch (error) {
        const errorData = error.response?.data;

        let errorMessage = 'Payment processing failed';
        if (errorData?.error?.explanation) {
            errorMessage = errorData.error.explanation;
        }

        sendErrorResponse(
            res,
            error.response?.status || 500,
            errorMessage,
            errorData
        );
    }
});

app.use((req, res) => {
    sendErrorResponse(res, 404, `Route ${req.method} ${req.path} not found`);
});

app.use((err, req, res, next) => {
    console.error('Unhandled error:', err);
    sendErrorResponse(
        res,
        err.status || 500,
        err.message || 'Internal server error',
        process.env.NODE_ENV === 'development' ? { stack: err.stack } : null
    );
});

// On Vercel (and other serverless platforms) the app is invoked per-request and
// must NOT bind to a port — Vercel sets process.env.VERCEL. Locally we still
// start a long-lived HTTP server so `npm start` / `npm run dev` work as before.
if (!process.env.VERCEL) {
    const server = app.listen(CONFIG.PORT, () => {
        console.log('\n' + '='.repeat(60));
        console.log('🚀 Mastercard Payment Gateway - Backend Server (HOSTED SESSION)');
        console.log('='.repeat(60));
        console.log('Environment:', process.env.NODE_ENV || 'development');
        console.log('Server URL:', `http://localhost:${CONFIG.PORT}`);
        console.log('Merchant ID:', CONFIG.MERCHANT_ID);
        console.log('API Version:', CONFIG.API_VERSION);
        console.log('');
        console.log('✅ CONFIGURATION:');
        console.log('   Channel: PAYER_APP (3DS handled by native SDK)');
        console.log('   Card Entry: session.js hosted fields in WKWebView (PCI DSS SAQ-A)');
        console.log('   3DS Auth: Native Gateway SDK (AuthenticationHandler + uSDK)');
        console.log('');
        console.log('Available Endpoints:');
        console.log('  POST   /create-session   - Create payment session');
        console.log('  PUT    /update-session   - Update session with order');
        console.log('  GET    /order/:orderId   - Get order details');
        console.log('  PUT    /payment          - Process payment');
        console.log('='.repeat(60));
        console.log();
    });

    process.on('SIGINT', () => {
        console.log('\n🛑 Shutting down gracefully...');
        server.close(() => {
            console.log('✅ Server closed');
            process.exit(0);
        });
    });

    process.on('SIGTERM', () => {
        console.log('\n🛑 Shutting down gracefully...');
        server.close(() => {
            console.log('✅ Server closed');
            process.exit(0);
        });
    });
}

// Export the Express app so Vercel's Node runtime can use it as a handler.
module.exports = app;