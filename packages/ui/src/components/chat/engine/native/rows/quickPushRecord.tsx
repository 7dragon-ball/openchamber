import React from 'react';
import { GitQuickPushRecordRow } from '@maduoduo/ui/components/chat/GitQuickPushRecordRow';
import { el } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';
import type { GitQuickPushRecord } from '@maduoduo/ui/stores/useGitQuickPushStore';

export type QuickPushRecordInput = {
    record: GitQuickPushRecord;
    isLastInFlow: boolean;
};

export class QuickPushRecordIslandView {
    readonly element: HTMLElement;
    private island: IslandHandle | null = null;
    private input: QuickPushRecordInput;

    constructor(input: QuickPushRecordInput, context: NativeContext) {
        this.element = el('div', 'relative w-full');
        this.input = input;
        this.island = context.islands.mount(this.element, this.renderIsland());
    }

    update(input: QuickPushRecordInput, _context: NativeContext): void {
        this.input = input;
        this.island?.update(this.renderIsland());
    }

    dispose(): void {
        this.island?.dispose();
        this.island = null;
    }

    private renderIsland(): React.ReactElement {
        return <GitQuickPushRecordRow record={this.input.record} isLastInFlow={this.input.isLastInFlow} />;
    }
}
