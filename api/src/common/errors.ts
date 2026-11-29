import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

/** خطأ تحقق برسالة عربية، مع اسم الحقل للواجهة */
export function invalid(message: string, field?: string): never {
  throw new BadRequestException({ message, field });
}

export function notFound(what: string): never {
  throw new NotFoundException({ message: `${what} غير موجود` });
}

export function conflict(message: string): never {
  throw new ConflictException({ message });
}

export function forbidden(message = 'ما عندك صلاحية لهالعملية'): never {
  throw new ForbiddenException({ message });
}
