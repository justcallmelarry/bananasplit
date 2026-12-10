import { pb } from '#lib/pocketbase.js';
import type { JoinGroupValues } from '#lib/schemas.js';

/** Online-only, like the rest of group administration, so not part of `#lib/repo`. */

export type InvitePreview =
	| { groupName: string; alreadyMember: true; groupId: string }
	| {
			groupName: string;
			alreadyMember: false;
			unclaimedParticipants: { id: string; name: string }[];
			canAddParticipant: boolean;
	  };

export type JoinResult = { groupId: string; participantId: string | null; alreadyMember: boolean };

const path = (code: string) => `/api/bananasplit/invite/${encodeURIComponent(code)}`;

/** 404 for an unknown code, 410 for a group scheduled for deletion. */
export function previewInvite(code: string): Promise<InvitePreview> {
	return pb.send<InvitePreview>(path(code), { method: 'GET' });
}

/** 409 when someone else claimed the participant first; field errors by schema key otherwise. */
export function joinGroup(code: string, values: JoinGroupValues): Promise<JoinResult> {
	return pb.send<JoinResult>(`${path(code)}/join`, { method: 'POST', body: values });
}
