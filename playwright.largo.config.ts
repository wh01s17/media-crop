import { defineConfig } from '@playwright/test';
import base from './playwright.config';

export default defineConfig(base, { testMatch: '*.manual.ts', timeout: 600_000 });
