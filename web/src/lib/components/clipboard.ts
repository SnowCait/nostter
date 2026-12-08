import { _ } from 'svelte-i18n';
import { get } from 'svelte/store';
import { toast } from './toast';

export async function copy(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		toast.add({ title: get(_)('actions.copy_failed'), description: '' });
		return false;
	}
}
