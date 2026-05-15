import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');
  await app.listen(3003, '0.0.0.0');
  console.log('🚀 Inventory Service running on port 3003');
}

bootstrap();
