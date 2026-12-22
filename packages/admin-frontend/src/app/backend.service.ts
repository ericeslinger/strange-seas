import { Injectable, inject } from '@angular/core';
import { httpsCallable } from 'firebase/functions';

import {
  AdoptExperimentScriptRequest,
  AdoptExperimentScriptResponse,
  ApproveOAuthAuthorizationRequest,
  ApproveOAuthAuthorizationResponse,
  CacheScriptAudioRequest,
  CacheScriptAudioResponse,
  CreateScriptRequest,
  GetOAuthAuthorizeInfoRequest,
  GetOAuthAuthorizeInfoResponse,
  ListLlmModelsRequest,
  ListLlmModelsResponse,
  OkResponse,
  PreviewSynthesisRequest,
  PreviewSynthesisResponse,
  PublishResponse,
  PublishScriptRequest,
  PublishScriptsRequest,
  PublishScriptsResponse,
  RevokeOAuthGrantRequest,
  RollbackScriptRequest,
  SaveDraftRequest,
  SetAdminGrantRequest,
  SetScriptEnabledRequest,
  StartCorpusBatchRequest,
  StartCorpusBatchResponse,
  StartRenderJobRequest,
  StartRenderJobResponse,
  StartScriptBatchRequest,
  StartScriptBatchResponse,
  StartScriptRunRequest,
  StartScriptRunResponse,
  UpdateConfigLimitsRequest,
  UpdatePipelineRequest,
  UpdatePipelineResponse,
  UpdateScriptMetadataRequest,
  UpdateScriptgenDefaultsRequest,
  UpsertScriptTypeRequest,
  UpsertVoiceClusterRequest,
  VersionResponse,
} from '@nightsky/schema';

import { FIREBASE_FUNCTIONS } from './firebase.providers';

/**
 * The typed door to @nightsky/admin-functions. Every write the console makes
 * goes through here; request and response types come from the schema package,
 * never redeclared (PLAN §4).
 */
@Injectable({ providedIn: 'root' })
export class BackendService {
  private readonly functions = inject(FIREBASE_FUNCTIONS);

  private call<Req, Res>(name: string) {
    const callable = httpsCallable<Req, Res>(this.functions, name);
    return async (data: Req): Promise<Res> => (await callable(data)).data;
  }

  readonly setAdminGrant = this.call<SetAdminGrantRequest, OkResponse>('setAdminGrant');
  readonly createScript = this.call<CreateScriptRequest, VersionResponse>('createScript');
  readonly saveDraft = this.call<SaveDraftRequest, VersionResponse>('saveDraft');
  readonly publishScript = this.call<PublishScriptRequest, PublishResponse>('publishScript');
  readonly rollbackScript = this.call<RollbackScriptRequest, PublishResponse>('rollbackScript');
  readonly updateScriptMetadata =
    this.call<UpdateScriptMetadataRequest, OkResponse>('updateScriptMetadata');
  readonly setScriptEnabled = this.call<SetScriptEnabledRequest, OkResponse>('setScriptEnabled');
  readonly upsertVoiceCluster =
    this.call<UpsertVoiceClusterRequest, OkResponse>('upsertVoiceCluster');
  readonly previewSynthesis =
    this.call<PreviewSynthesisRequest, PreviewSynthesisResponse>('previewSynthesis');
  readonly updateConfigLimits =
    this.call<UpdateConfigLimitsRequest, OkResponse>('updateConfigLimits');
  readonly startScriptRun =
    this.call<StartScriptRunRequest, StartScriptRunResponse>('startScriptRun');
  readonly adoptExperimentScript =
    this.call<AdoptExperimentScriptRequest, AdoptExperimentScriptResponse>('adoptExperimentScript');
  readonly listLlmModels =
    this.call<ListLlmModelsRequest, ListLlmModelsResponse>('listLlmModels');
  readonly upsertScriptType = this.call<UpsertScriptTypeRequest, OkResponse>('upsertScriptType');
  readonly updatePipeline =
    this.call<UpdatePipelineRequest, UpdatePipelineResponse>('updatePipeline');
  readonly startScriptBatch =
    this.call<StartScriptBatchRequest, StartScriptBatchResponse>('startScriptBatch');
  readonly publishScripts =
    this.call<PublishScriptsRequest, PublishScriptsResponse>('publishScripts');
  readonly startCorpusBatch =
    this.call<StartCorpusBatchRequest, StartCorpusBatchResponse>('startCorpusBatch');
  readonly updateScriptgenDefaults =
    this.call<UpdateScriptgenDefaultsRequest, OkResponse>('updateScriptgenDefaults');
  readonly cacheScriptAudio =
    this.call<CacheScriptAudioRequest, CacheScriptAudioResponse>('cacheScriptAudio');
  readonly startRenderJob =
    this.call<StartRenderJobRequest, StartRenderJobResponse>('startRenderJob');
  readonly getOAuthAuthorizeInfo =
    this.call<GetOAuthAuthorizeInfoRequest, GetOAuthAuthorizeInfoResponse>('getOAuthAuthorizeInfo');
  readonly approveOAuthAuthorization =
    this.call<ApproveOAuthAuthorizationRequest, ApproveOAuthAuthorizationResponse>(
      'approveOAuthAuthorization',
    );
  readonly revokeOAuthGrant = this.call<RevokeOAuthGrantRequest, OkResponse>('revokeOAuthGrant');
}
