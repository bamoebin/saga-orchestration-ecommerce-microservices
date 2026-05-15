import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');
  await app.listen(3005, '0.0.0.0');
  console.log('🚀 Shipping Service running on port 3005');
}

bootstrap();
