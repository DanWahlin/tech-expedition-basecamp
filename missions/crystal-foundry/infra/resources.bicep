// The Crystal Foundry: SmartTodo's Functions API and a Microsoft Foundry resource.

param environmentName string
param location string
param tags object
param apiClientId string
param learnerId string
param requestLimit int
param siteOrigins array

var token = toLower(uniqueString(subscription().id, resourceGroup().id, environmentName))
var expectedDeployment = 'smarttodo-steps'
var expectedProject = 'smarttodo'
var foundryHost = '${foundry.properties.customSubDomainName}.services.ai.azure.com'

// ---------- Monitoring ----------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${token}'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-${token}'
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
  }
}

// ---------- Storage for the Functions host (managed identity, no shared keys) ----------
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'st${token}'
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
  }
}

resource blobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
}

resource packages 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'deploymentpackage'
}

resource usage 'Microsoft.Storage/storageAccounts/tableServices/tables@2023-05-01' = {
  name: '${storage.name}/default/RoomUsage'
}

// ---------- Functions API (Flex Consumption) ----------
resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: 'plan-${token}'
  location: location
  tags: tags
  kind: 'functionapp'
  sku: { name: 'FC1', tier: 'FlexConsumption' }
  properties: { reserved: true }
}

resource api 'Microsoft.Web/sites@2024-04-01' = {
  name: 'func-${token}'
  location: location
  tags: union(tags, { 'azd-service-name': 'api' })
  kind: 'functionapp,linux'
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      minTlsVersion: '1.2'
      cors: { allowedOrigins: union(siteOrigins, ['http://localhost:4322', 'http://localhost:4323']) }
      appSettings: [
        { name: 'ROOM_REQUEST_LIMIT', value: string(requestLimit) }
        { name: 'ROOM_LEARNER_ID', value: learnerId }
        { name: 'ROOM_TABLE_URL', value: storage.properties.primaryEndpoints.table }
        { name: 'ROOM_FOUNDRY_HOST', value: foundryHost }
        { name: 'AzureWebJobsStorage__accountName', value: storage.name }
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'FOUNDRY_PROJECT_ENDPOINT', value: 'https://${foundryHost}/api/projects/${expectedProject}' }
        { name: 'FOUNDRY_DEPLOYMENT', value: 'smarttodo-step' }
      ]
    }
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${packages.name}'
          authentication: { type: 'SystemAssignedIdentity' }
        }
      }
      scaleAndConcurrency: {
        maximumInstanceCount: 40
        instanceMemoryMB: 2048
      }
      runtime: { name: 'node', version: '22' }
    }
  }
}

resource auth 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: api
  name: 'authsettingsV2'
  properties: {
    platform: { enabled: true }
    globalValidation: {
      requireAuthentication: true
      unauthenticatedClientAction: 'Return401'
      excludedPaths: [ '/api/health' ]
    }
    identityProviders: {
      azureActiveDirectory: {
        enabled: true
        registration: {
          clientId: apiClientId
          openIdIssuer: '${environment().authentication.loginEndpoint}${tenant().tenantId}/v2.0'
        }
        validation: {
          allowedAudiences: [ apiClientId ]
          defaultAuthorizationPolicy: {
            allowedPrincipals: { identities: [ learnerId ] }
          }
        }
      }
    }
  }
}

// The host reads and writes its storage with the app's identity.
var storageRoles = {
  blobOwner: 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b'
  queueContributor: '974c5e8b-45b9-4653-ba55-5f855dd0fb88'
  tableContributor: '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3'
}
resource apiStorageAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for role in items(storageRoles): {
  name: guid(storage.id, api.id, role.value)
  scope: storage
  properties: {
    principalId: api.identity.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', role.value)
  }
}]

// ---------- Microsoft Foundry ----------
resource foundry 'Microsoft.CognitiveServices/accounts@2025-06-01' = {
  name: 'ai-${token}'
  location: location
  tags: tags
  kind: 'AIServices'
  sku: { name: 'S0' }
  identity: { type: 'SystemAssigned' }
  properties: {
    customSubDomainName: 'ai-${token}'
    publicNetworkAccess: 'Enabled'
    // Keys are off: callers must use Microsoft Entra ID.
    disableLocalAuth: true
    allowProjectManagement: true
  }
}

output API_URL string = 'https://${api.properties.defaultHostName}'
output FUNCTION_APP_NAME string = api.name
output FUNCTION_PRINCIPAL_ID string = api.identity.principalId
output FOUNDRY_ACCOUNT_NAME string = foundry.name
output FOUNDRY_PROJECT_ENDPOINT string = 'https://${foundryHost}/api/projects/${expectedProject}'
output EXPECTED_DEPLOYMENT string = expectedDeployment
