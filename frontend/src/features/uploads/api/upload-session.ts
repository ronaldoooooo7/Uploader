// Requests used by the upload engine (start -> part URLs -> heartbeat -> complete, or resume).
import { api } from "@/lib/api-client";
import type { ClientConfig, FileIdentity, PartUrl, StartUploadInput, StoredPart, Upload } from "@/types/api";

export interface StartUploadResponse {
  upload: Upload;
  client_config: ClientConfig;
}

export interface ResumeUploadResponse extends StartUploadResponse {
  uploaded_parts: StoredPart[];
}

export const startUpload = async (input: StartUploadInput): Promise<StartUploadResponse> =>
  (await api.post<StartUploadResponse>("/uploads/", input)).data;

export const resumeUpload = async (id: string, identity: FileIdentity): Promise<ResumeUploadResponse> =>
  (await api.post<ResumeUploadResponse>(`/uploads/${id}/resume/`, identity)).data;

export const getPartUrls = async (id: string, partNumbers: number[]): Promise<PartUrl[]> =>
  (await api.post<{ parts: PartUrl[] }>(`/uploads/${id}/parts/`, { part_numbers: partNumbers })).data.parts;

export const reportProgress = async (id: string, uploadedBytes: number): Promise<void> => {
  await api.post(`/uploads/${id}/progress/`, { uploaded_bytes: uploadedBytes });
};

export const completeUpload = async (id: string): Promise<Upload> =>
  (await api.post<{ upload: Upload }>(`/uploads/${id}/complete/`)).data.upload;
