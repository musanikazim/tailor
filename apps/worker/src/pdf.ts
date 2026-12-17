import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { chromium, type Browser } from 'playwright-core';
import { fontCss } from './fonts.js';

/**
 * Turns a receipt page into an A5 PDF with headless Chromium (RCP-3).
 * One browser is started on first use and shared by all jobs; each job gets
 * its own page, closed when done.
 */
@Injectable()
export class PdfRenderer implements OnApplicationShutdown {
  private readonly logger = new Logger('Pdf');
  private browser: Promise<Browser> | undefined;

  async render(html: string): Promise<Buffer> {
    const browser = await this.start();
    const page = await browser.newPage();
    try {
      await page.setContent(html, { waitUntil: 'load' });
      await page.addStyleTag({ content: fontCss() });
      // Wait for the inlined fonts, so Urdu never prints in a fallback font.
      // (Passed as text because the worker is compiled without browser types.)
      await page.evaluate('document.fonts.ready.then(() => true)');
      // The page size and margins come from the template's @page rule.
      return await page.pdf({ preferCSSPageSize: true, printBackground: false });
    } finally {
      await page.close();
    }
  }

  private start(): Promise<Browser> {
    if (!this.browser) {
      const executablePath = process.env.CHROMIUM_PATH || undefined;
      this.logger.log(`Starting Chromium${executablePath ? ` from ${executablePath}` : ''}`);
      // Nest handles process signals. Drain the queue before closing Chromium.
      const pending = chromium.launch({
        executablePath,
        args: ['--no-sandbox'],
        handleSIGTERM: false,
        handleSIGINT: false,
        handleSIGHUP: false,
      });
      this.browser = pending;
      const clear = () => {
        if (this.browser === pending) this.browser = undefined;
      };
      void pending.then((browser) => browser.once('disconnected', clear), clear);
    }
    return this.browser;
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.browser) await (await this.browser).close();
  }
}
