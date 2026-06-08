# Mastercard Payment Gateway - Backend Server

Production-ready Node.js backend for Mastercard Payment Gateway integration.

## Features

- ✅ Session creation and management
- ✅ Payment processing with 3DS authentication
- ✅ Automatic retry logic for network failures
- ✅ Comprehensive error handling
- ✅ Request/response logging
- ✅ Health check endpoint
- ✅ CORS support for mobile apps
- ✅ Environment-based configuration

## Prerequisites

- Node.js 14.x or higher
- npm or yarn
- Mastercard Gateway test credentials

## Installation

```bash
# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Edit .env with your credentials
nano .env
```

## Configuration

Edit `.env` file:

```
MERCHANT_ID=TESTMIDtesting00
API_USERNAME=merchant.TESTMIDtesting00
API_PASSWORD=your_password_here
GATEWAY_BASE_URL=https://mtf.gateway.mastercard.com
API_VERSION=76
PORT=3005
```

## Running the Server

### Development Mode
```bash
npm run dev
```

### Production Mode
```bash
npm start
```

## API Endpoints

### POST /create-session
Creates a new payment session.

**Response:**
```json
{
  "success": true,
  "sessionId": "SESSION0002...",
  "apiVersion": "76",
  "merchantId": "TESTMIDtesting00"
}
```

### PUT /update-session
Updates session with order details.

**Request:**
```json
{
  "sessionId": "SESSION0002...",
  "amount": "10.00",
  "currency": "USD"
}
```

**Response:**
```json
{
  "success": true,
  "sessionId": "SESSION0002...",
  "orderId": "83f37c31...",
  "amount": "10.00",
  "currency": "USD"
}
```

### PUT /payment
Processes the payment after authentication.

**Request:**
```json
{
  "sessionId": "SESSION0002...",
  "orderId": "83f37c31...",
  "authTransactionId": "5AD9DFA7..."
}
```

**Response:**
```json
{
  "success": true,
  "orderId": "83f37c31...",
  "transactionId": "dbe2738b...",
  "result": "SUCCESS",
  "gatewayCode": "APPROVED"
}
```

### GET /health
Health check endpoint.

## Error Handling

All endpoints return consistent error format:

```json
{
  "success": false,
  "error": "Error message",
  "details": {...},
  "timestamp": "2026-01-18T..."
}
```

## Network Retry Logic

- Automatically retries failed requests up to 3 times
- Exponential backoff between retries
- Does not retry client errors (4xx)
- Configurable timeout (30 seconds)

## Logging

Set `LOG_LEVEL=debug` in `.env` for detailed request/response logging.

## Testing

Test with curl:

```bash
# Create session
curl -X POST http://localhost:3005/create-session

# Health check
curl http://localhost:3005/health
```

## Production Deployment

1. Set `NODE_ENV=production` in `.env`
2. Use a process manager (PM2):
   ```bash
   npm install -g pm2
   pm2 start server.js --name mastercard-backend
   ```
3. Set up reverse proxy (nginx)
4. Enable HTTPS
5. Configure firewall rules

## Security Considerations

- ⚠️ Never commit `.env` file
- ⚠️ Use strong API passwords
- ⚠️ Enable HTTPS in production
- ⚠️ Implement rate limiting
- ⚠️ Use environment variables for secrets
- ⚠️ Keep dependencies updated

## Support

For issues with Mastercard Gateway API, contact Mastercard support.

## License

MIT
