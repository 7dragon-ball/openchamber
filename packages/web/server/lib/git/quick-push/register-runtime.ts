import type { Application } from '../../shared/http-contracts.js';
import type { createNetworkOperations } from '../network-operations.js';
import type { createBindingService } from '../../source-control/binding-service.js';
import { registerQuickPushRoutes } from './routes.js';
import { createQuickPushRecordsStore } from './records.js';

interface QuickPushRuntimeRouteDependencies {
  networkOperations?: ReturnType<typeof createNetworkOperations>;
  getSourceControlBinding?: ReturnType<typeof createBindingService>['get'];
  dataDir: string;
  broadcast: (event: { type: 'openchamber:quick-push-records-changed'; properties: { sessionId: string } }) => void;
}

export const registerQuickPushRuntimeRoutes = (app: Application, deps: QuickPushRuntimeRouteDependencies) => {
  registerQuickPushRoutes(app, {
    networkOperations: deps.networkOperations,
    getSourceControlBinding: deps.getSourceControlBinding,
    recordsStore: createQuickPushRecordsStore({ dataDir: deps.dataDir }),
    onRecordsChanged: (sessionId) => deps.broadcast({
      type: 'openchamber:quick-push-records-changed',
      properties: { sessionId },
    }),
  });
};
