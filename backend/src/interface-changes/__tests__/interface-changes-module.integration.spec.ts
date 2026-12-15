// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';

// The wiring of the interface change routes, on the application as main.ts builds it (minus what
// it does after `listen`): the real module gives its controller the service of the routes, and that
// service the four command services of the modules it imports. The HTTP probe beside this file
// builds them by hand.

process.env.JWT_SECRET ||= 'interface-changes-module-spec';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'interface-changes-module-spec';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'interface-changes-module-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
  // The application module first, as main.ts loads it: its imports settle the modules' cycles.
  const { AppModule } = require('../../app.module');
  const { AppInstancesService } = require('../../app-instances/app-instances.service');
  const { InterfaceInstanceCommandsService } = require('../../interface-bindings/interface-instance-commands.service');
  const { InterfaceSharingCommandsService } = require('../../interface-bindings/interface-sharing-commands.service');
  const { InterfaceRouteChangeService } = require('../../interfaces/interface-route-change');
  const { InterfaceChangesController } = require('../interface-changes.controller');
  const { InterfaceChangesModule } = require('../interface-changes.module');
  const { InterfaceChangesService } = require('../interface-changes.service');
  const { InterfaceSeriesService } = require('../../interface-series/interface-series.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  try {
    const service = app.select(InterfaceChangesModule).get(InterfaceChangesService);
    assert.equal((app.get(InterfaceChangesController) as any).changes, service, 'the controller holds the service of the routes');
    for (const [field, type] of Object.entries({
      instances: InterfaceInstanceCommandsService,
      sharing: InterfaceSharingCommandsService,
      route: InterfaceRouteChangeService,
      deployments: AppInstancesService,
      series: InterfaceSeriesService,
    })) {
      assert.ok((service as any)[field] instanceof type, `the service's ${field} is not injected`);
    }
    console.log('ok - the application wires the interface change routes to the command services');
  } finally {
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
