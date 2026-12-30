import { CustomersController } from "@customer/controllers/customers.controller";
import { CustomersRepository } from "@customer/repositories/customers.repository";
import { CustomersService } from "@customer/services/customers.service";
import { Module } from "@nestjs/common";

@Module({
  controllers: [CustomersController],
  providers: [CustomersRepository, CustomersService],
})
export class AppModule {}
