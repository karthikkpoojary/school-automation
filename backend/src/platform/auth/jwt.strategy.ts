import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AbacScope } from '../../common/context/tenant.context';

export interface JwtPayload {
  sub: string;
  iid: string | null;
  cid: string | null;
  mid: string;
  role: string;
  perms: string[];
  abac: AbacScope;
  type: 'access';
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret-change-in-prod'),
    });
  }

  validate(payload: JwtPayload) {
    return {
      userId: payload.sub,
      institutionId: payload.iid,
      campusId: payload.cid,
      membershipId: payload.mid,
      role: payload.role,
      permissions: payload.perms || [],
      abacScope: payload.abac || {},
    };
  }
}
