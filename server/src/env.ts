import { config } from 'dotenv'

// Render injects production variables. Only local runs use the .env fallback.
if (process.env.NODE_ENV !== 'production') config({ override: false, quiet: true })
