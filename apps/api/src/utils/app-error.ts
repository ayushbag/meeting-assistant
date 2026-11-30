import { HTTPSTATUS, type HttpStatusCodeType } from '../config/http.config.js';
import { ErrorCodeEnum, type ErrorCodeEnumType } from '../enums/error-code.enum.js';

/**
 * Base application error class.
 * Provides a consistent structure for all operational errors
 * (includes status code, message, and optional error code).
 */

export class AppError extends Error {
    public statusCode: HttpStatusCodeType;
    public errorCode?: ErrorCodeEnumType;

    constructor(
        message: string,
        statusCode: HttpStatusCodeType = HTTPSTATUS.INTERNAL_SERVER_ERROR,
        errorCode?: ErrorCodeEnumType,
    ) {
        super(message);
        this.statusCode = statusCode;
        if (errorCode !== undefined) {
            this.errorCode = errorCode;
        }
        Error.captureStackTrace(this, this.constructor);
    }
}

export class HttpException extends AppError {
    constructor(
        message = 'Http Exception Error',
        statusCode: HttpStatusCodeType,
        errorCode?: ErrorCodeEnumType,
    ) {
        super(message, statusCode, errorCode);
    }
}

export class InternalServerError extends AppError {
    constructor(message = 'Internal Server Error', errorCode?: ErrorCodeEnumType) {
        super(
            message,
            HTTPSTATUS.INTERNAL_SERVER_ERROR,
            errorCode || ErrorCodeEnum.INTERNAL_SERVER_ERROR,
        );
    }
}

export class NotFoundException extends AppError {
    constructor(message = 'Resource not found', errorCode?: ErrorCodeEnumType) {
        super(message, HTTPSTATUS.NOT_FOUND, errorCode || ErrorCodeEnum.RESOURCE_NOT_FOUND);
    }
}

export class BadRequestException extends AppError {
    constructor(message = 'Bad Request', errorCode?: ErrorCodeEnumType) {
        super(message, HTTPSTATUS.BAD_REQUEST, errorCode || ErrorCodeEnum.VALIDATION_ERROR);
    }
}

export class UnauthorizedException extends AppError {
    constructor(message = 'Unauthorized Access', errorCode?: ErrorCodeEnumType) {
        super(message, HTTPSTATUS.UNAUTHORIZED, errorCode || ErrorCodeEnum.ACCESS_UNAUTHORIZED);
    }
}

export class UnprocessableEntityException extends AppError {
    constructor(message = 'Unprocessable Entity', errorCode?: ErrorCodeEnumType) {
        super(
            message,
            HTTPSTATUS.UNPROCESSABLE_ENTITY,
            errorCode || ErrorCodeEnum.VALIDATION_ERROR,
        );
    }
}
