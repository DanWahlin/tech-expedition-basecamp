targetScope = 'subscription'

@minLength(1)
@maxLength(40)
@description('Name of the azd environment. Used in resource names and tags.')
param environmentName string

@minLength(1)
@description('Select a region with available Global Standard chat capacity.')
param location string

@minLength(36)
@maxLength(36)
param apiClientId string
@minLength(36)
@maxLength(36)
param learnerId string
@minLength(36)
@maxLength(36)
param labRunId string
@minValue(1)
@maxValue(100)
param requestLimit int = 12
param siteOrigins array = ['https://techexpeditions.dev', 'https://techexpedition.dev', 'https://white-rock-0555a230f.8.azurestaticapps.net']

var tags = { 'azd-env-name': environmentName, 'escape-room': 'crystal-forge', 'lab-run': labRunId }

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

module resources 'resources.bicep' = {
  name: 'crystal-forge-resources'
  scope: rg
  params: {
    environmentName: environmentName
    location: location
    tags: tags
    learnerId: learnerId
    apiClientId: apiClientId
    requestLimit: requestLimit
    siteOrigins: siteOrigins
  }
}

output AZURE_LOCATION string = location
output AZURE_TENANT_ID string = tenant().tenantId
output AZURE_RESOURCE_GROUP string = rg.name
output API_URL string = resources.outputs.API_URL
output FUNCTION_APP_NAME string = resources.outputs.FUNCTION_APP_NAME
output FUNCTION_PRINCIPAL_ID string = resources.outputs.FUNCTION_PRINCIPAL_ID
output FOUNDRY_ACCOUNT_NAME string = resources.outputs.FOUNDRY_ACCOUNT_NAME
output FOUNDRY_PROJECT_ENDPOINT string = resources.outputs.FOUNDRY_PROJECT_ENDPOINT
output EXPECTED_DEPLOYMENT string = resources.outputs.EXPECTED_DEPLOYMENT
output SMARTTODO_API_CLIENT_ID string = apiClientId
