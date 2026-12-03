import { HttpStatus } from "@nestjs/common";
import { HttpException } from "@nestjs/common/exceptions";

export class ScopePermissionsException extends HttpException {
  constructor(message: { code: string; message: string }) {
    super(message, HttpStatus.FORBIDDEN);
  }
}
