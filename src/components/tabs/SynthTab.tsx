import React from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import SynthTextTab from './SynthTextTab';
import SynthImagesTab from './SynthImagesTab';
import CohortBuilder from './CohortBuilder';
import type { CohortWorkspace } from '@/lib/cohort';
import type { UploadedDataset } from '@/lib/dataUpload';

interface SynthTabProps {
  workspace: CohortWorkspace;
  onChange: React.Dispatch<React.SetStateAction<CohortWorkspace>>;
  onUseDataset: (dataset: UploadedDataset & { summary: string }, destination: 'data' | 'basic') => void;
  onOpenSettings: () => void;
}
const SynthTab: React.FC<SynthTabProps> = (props) => {
  return (
    <Tabs defaultValue="cohort" className="w-full">
      <div className="container mx-auto flex justify-center pt-4">
        <TabsList>
          <TabsTrigger id="synth-cohort-subtab" value="cohort">Cohort builder</TabsTrigger>
          <TabsTrigger id="synth-text-subtab" value="text">Text</TabsTrigger>
          <TabsTrigger id="synth-images-subtab" value="image">Image</TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="cohort">
        <CohortBuilder {...props} />
      </TabsContent>

      <TabsContent value="text">
        <SynthTextTab />
      </TabsContent>

      <TabsContent value="image">
        <SynthImagesTab />
      </TabsContent>
    </Tabs>
  );
};

export default SynthTab;
