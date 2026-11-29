import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client';

/** كل الأخطاء بترجع للواجهة بنفس الشكل: { message, field? } وبالعربي */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const r = exception.getResponse();
      let message = typeof r === 'string' ? r : ((r as { message?: unknown }).message ?? exception.message);
      if (Array.isArray(message)) message = message.join('، ');
      if (status === 400 && typeof message === 'string' && /uuid/i.test(message)) message = 'المعرّف غير صالح';
      if (status === 404 && typeof message === 'string' && message.startsWith('Cannot')) message = 'المسار غير موجود';
      const field = typeof r === 'object' ? (r as { field?: string }).field : undefined;
      res.status(status).json({ message, field });
      return;
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        res.status(409).json({ message: 'السجل موجود من قبل (قيمة مكررة)' });
        return;
      }
      if (exception.code === 'P2025') {
        res.status(404).json({ message: 'السجل غير موجود' });
        return;
      }
      if (exception.code === 'P2028') {
        res.status(503).json({ message: 'النظام مشغول بعملية تانية، جرّب كمان مرة' });
        return;
      }
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(500).json({ message: 'صار خطأ غير متوقع بالنظام' });
  }
}
