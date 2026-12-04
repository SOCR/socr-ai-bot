import React, { useState, useEffect } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { listDatasets, fetchDataset } from '@/lib/webr';
import FeedbackForm from '../FeedbackForm';
import apiService from '@/lib/apiService';
import { demoQuestions } from '@/lib/demoData';
import BasicTabHeader from '../basic/BasicTabHeader';
import CodeResultDisplay from '../basic/CodeResultDisplay';
import ControlPanel from '../basic/ControlPanel';
import SessionPanel from '../basic/SessionPanel';
import openaiApiClient from '../../services/openaiApiClient';
import googleApiClient from '../../services/googleApiClient';
import { ChatMessage } from '../../services/types';
import { apiKeyStorage } from '@/lib/utils';
import { estimateTextCost, recordUsage } from '@/lib/usageTracking';
import { loadDraft, saveDraft, saveSession, GenerateSessionData } from '@/lib/sessionHistory';

interface GenerateTabProps {
  onOpenSettings: () => void;
  onDatasetChange?: (dataset: string | null, data: any | null) => void;
  selectedDataset?: string | null;
  uploadedData?: any | null;
  onNavigateToDataTab?: () => void;
}

const GenerateTab: React.FC<GenerateTabProps> = ({
  onOpenSettings,
  onDatasetChange,
  selectedDataset: propSelectedDataset,
  uploadedData: propUploadedData,
  onNavigateToDataTab
}) => {
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState<null | {
    code: string;
    output: string;
    error?: string;
    plot?: string;
    datasetSummary?: string;
    datasetRows?: any[];
  }>(null);
  const [selectedDataset, setSelectedDataset] = useState<string | null>(propSelectedDataset || null);
  const [uploadedData, setUploadedData] = useState<any | null>(propUploadedData || null);
  const [datasetOptions, setDatasetOptions] = useState<{ value: string; label: string }[]>([]);
  const [selectedModel, setSelectedModel] = useState('gpt-4o-mini');
  const [lastRequestCost, setLastRequestCost] = useState<{ tokens: number; costUsd: number } | null>(null);
  const hasRestoredDraft = React.useRef(false);

  // Add model options identical to AskTab
  const modelOptions = [
    { value: 'gpt-4o-mini', label: 'Choose Model: (Default GPT-4o-mini)' },
    { value: 'gpt-4o', label: 'GPT-4o' },
    { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    { value: 'gemini-2.0-flash-lite', label: 'Gemini 2.0 Flash Lite' },
    { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash' },
    { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro' },
  ];

  // Handle model selection change
  const handleModelChange = (value: string) => {
    setSelectedModel(value);
  };

  // Use the props if they're passed in
  useEffect(() => {
    if (propSelectedDataset !== undefined) {
      setSelectedDataset(propSelectedDataset);
    }
    if (propUploadedData !== undefined) {
      setUploadedData(propUploadedData);
    }
  }, [propSelectedDataset, propUploadedData]);

  // Restore the last unsaved draft (prompt/code/result) so a page refresh doesn't lose work
  useEffect(() => {
    if (hasRestoredDraft.current) return;
    hasRestoredDraft.current = true;

    const draft = loadDraft();
    if (!draft) return;

    if (draft.prompt) setPrompt(draft.prompt);
    if (draft.selectedModel) setSelectedModel(draft.selectedModel);
    if (draft.result) setResult(draft.result);
    if (!propSelectedDataset && !propUploadedData && draft.selectedDataset) {
      setSelectedDataset(draft.selectedDataset);
    }
  }, []);

  const persistDraft = (overrides: Partial<GenerateSessionData> = {}) => {
    saveDraft({
      prompt,
      selectedModel,
      selectedDataset,
      datasetName: selectedDataset || uploadedData?.name || null,
      result,
      ...overrides,
    });
  };

  const currentSessionData = (): GenerateSessionData => ({
    prompt,
    selectedModel,
    selectedDataset,
    datasetName: selectedDataset || uploadedData?.name || null,
    result,
  });

  const handleSaveSession = (name: string) => {
    if (!result) {
      toast({
        title: "Nothing to save yet",
        description: "Run a prompt first, then save the session.",
        variant: "destructive"
      });
      return;
    }
    saveSession(name, currentSessionData());
    toast({
      title: "Session saved",
      description: `Saved as "${name || 'untitled session'}". Find it under Restore Session.`
    });
  };

  const handleLoadSession = (data: GenerateSessionData) => {
    setPrompt(data.prompt);
    setSelectedModel(data.selectedModel);
    setSelectedDataset(data.selectedDataset);
    setResult(data.result);
    setLastRequestCost(null);
    toast({
      title: "Session restored",
      description: data.datasetName ? `Restored session using ${data.datasetName}.` : "Restored session."
    });
  };

  // Fetch available R datasets when component mounts
  useEffect(() => {
    const fetchDatasets = async () => {
      try {
        setLoading(true);
        const datasets = await listDatasets();
        setDatasetOptions(datasets);
      } catch (error) {
        console.error('Error fetching datasets:', error);
        toast({
          title: "Error",
          description: "Failed to load R datasets",
          variant: "destructive"
        });
      } finally {
        setLoading(false);
      }
    };

    fetchDatasets();
  }, [toast]);

  const handleSubmit = async (inputPrompt: string, source: 'prompt' | 'guided' = 'prompt') => {
    if (!inputPrompt.trim() || loading) return;

    // Check if user has the appropriate API key for the selected model
    if (selectedModel.startsWith("gpt") && !apiKeyStorage.hasOpenAIApiKey()) {
      toast({
        title: "API Key Required",
        description: "Please add your OpenAI API key in Settings to use GPT models.",
        variant: "destructive"
      });
      onOpenSettings(); // Open settings dialog
      return;
    } else if (selectedModel.startsWith("gemini") && !apiKeyStorage.hasGeminiApiKey()) {
      toast({
        title: "API Key Required",
        description: "Please add your Gemini API key in Settings to use Gemini models.",
        variant: "destructive"
      });
      onOpenSettings(); // Open settings dialog
      return;
    }

    // Guided requests run independently of the example/custom prompt editor.
    if (source === 'prompt') setPrompt(inputPrompt);
    setLoading(true);

    // Get dataset summary and preview rows from uploadedData if available
    const datasetSummary = uploadedData?.summary || null;
    const datasetRows = uploadedData?.data ? uploadedData.data.slice(0, 20) : null;
    const datasetName = selectedDataset || (uploadedData?.name || "unknown");

    try {
      // Check if the prompt is about summary statistics
      const isSummaryRequest = inputPrompt.toLowerCase().includes('summary statistics') ||
                              inputPrompt.toLowerCase().includes('summarize') ||
                              inputPrompt.toLowerCase().includes('summary of');

      // Create detailed system prompt with dataset information
      let systemPrompt = `You are an expert R programmer for the SOCR (Statistical Online Computational Resource) AI Bot.
Generate clean, well-commented R code to analyze the dataset according to the user's request.
${datasetSummary ? `\nHere's information about the dataset structure:\n${datasetSummary}` : ""}
${datasetRows && datasetRows.length > 0 ? `\nHere's a preview of the first few rows of data (up to 5 shown here):
${JSON.stringify(datasetRows.slice(0, 5), null, 2)}` : ""}

CRITICAL REQUIREMENTS:
1. Output ONLY valid R code - NO markdown, NO code blocks, NO explanations
2. Assume the data is already loaded into a variable called 'df'
3. Use only valid R variable names and syntax
4. Include library() calls at the top for any packages needed

READABLE EXECUTION OUTPUT:
The API response must remain pure R code. Within that code, use cat() to print Markdown headings
with blank lines around them: "## Overview", "## Results", and "## Checks and limitations".
In Overview, report the analysis performed, relevant variables, and actual number of rows used,
including exclusions for missing values. In Results, explicitly print the computed statistics and
short plain-language interpretations using the actual computed values. Never invent findings.
For compact tables, if knitr is available, print(knitr::kable(table, format = "pipe", digits = 3));
otherwise print aligned base R tables. Keep p-values in scientific notation when needed rather
than rounding small p-values to zero. In Checks and limitations, state relevant assumptions,
diagnostics and limitations supported by this run. Preserve warnings and uncertainty.
Avoid dumping entire datasets. Label plots with variables and units when known.

${isSummaryRequest ? `
For summary statistics requests:
1. Use base R functions like summary(), mean(), median(), sd(), etc. for statistics (DO NOT use the psych package)
2. Format the output as markdown text for better readability
3. Use printed knitr::kable(..., format = "pipe") tables when available; otherwise print base R tables
4. Include both numerical summaries and textual interpretation
5. DO NOT generate plots for summary statistics
6. Example approach:
   - Use summary(df) for quick overview
   - Use sapply(df, class) to show data types
   - For numerical columns, show mean, median, sd, min, max
   - For categorical columns, show frequency tables
   - Wrap table outputs with knitr::kable() to get markdown formatting
` : `
Important guidelines:
1. Always include library imports at the top of your code
2. Assume the data is already loaded into a variable called 'df'
3. Include appropriate data cleaning and validation steps
4. Generate well-commented, concise, readable R code
5. For visualizations, use ggplot2 with appropriate styling and labels
`}

Remember: Output pure R code only, no markdown formatting or code blocks.`;

      // Prepare messages for the LLM API
      const userMessage: ChatMessage = {
        role: 'user',
        content: `Generate R code for this request: ${inputPrompt}`,
      };

      const systemMessage: ChatMessage = {
        role: 'system',
        content: systemPrompt,
      };

      const messagesForApi = [systemMessage, userMessage];
      let generatedCode: string;

      // Call the appropriate API based on the model name
      // Get the user's temperature setting from the API service
      const temperature = apiService.getTemperature();

      const modelUsed = selectedModel || "gpt-4o-mini";
      const completion = (selectedModel.startsWith("gpt") || !selectedModel.startsWith("gemini"))
        // Default to OpenAI if not specified or starts with "gpt"
        ? await openaiApiClient.sendMessage(messagesForApi, modelUsed, temperature)
        // Use Google's Gemini API
        : await googleApiClient.sendMessage(messagesForApi, selectedModel, temperature);

      generatedCode = completion.text;

      if (completion.usage) {
        const costUsd = estimateTextCost(modelUsed, completion.usage);
        recordUsage({
          model: modelUsed,
          tabSource: 'Generate Tab',
          promptTokens: completion.usage.promptTokens,
          completionTokens: completion.usage.completionTokens,
          costUsd,
        });
        setLastRequestCost({ tokens: completion.usage.totalTokens, costUsd });
      } else {
        setLastRequestCost(null);
      }

      // Clean the generated code - remove any markdown formatting
      generatedCode = generatedCode.replace(/```r\n?/g, '').replace(/```\n?/g, '').trim();

      // Additional cleaning: remove any remaining backticks
      generatedCode = generatedCode.replace(/`/g, '');

      console.log('Generated R code:', generatedCode);

      // Validate the generated code
      if (!generatedCode || generatedCode.length === 0) {
        throw new Error('Generated code is empty');
      }

      // More comprehensive validation for common issues that cause "zero-length variable name" error
      console.log('Validating generated code...');

      // Check for empty string assignments
      if (generatedCode.includes('""')) {
        console.warn('Generated code contains empty strings, this might cause issues');
      }

      // Check for potential variable assignment issues
      if (generatedCode.match(/\s*=\s*[,\s\n]/)) {
        console.warn('Generated code might contain empty variable assignments');
        // Try to clean up empty assignments
        generatedCode = generatedCode.replace(/\s*=\s*[,\s]*\n/g, '\n');
      }

      // Check for empty column names or similar patterns that could cause the error
      if (generatedCode.match(/["`']\s*["`']/)) {
        console.warn('Generated code contains empty string literals');
        // Replace empty string literals with placeholder names
        generatedCode = generatedCode.replace(/["`']\s*["`']/g, '"placeholder"');
      }

      // Check for problematic patterns that often cause this specific error
      const problematicPatterns = [
        /names\(\s*\)\s*<-/,  // names() <- something
        /colnames\(\s*\)\s*<-/, // colnames() <- something
        /rownames\(\s*\)\s*<-/, // rownames() <- something
        /=\s*c\(\s*,/, // = c(, ...)
        /=\s*$/, // assignment with nothing after =
      ];

      problematicPatterns.forEach((pattern, index) => {
        if (pattern.test(generatedCode)) {
          console.warn(`Found problematic pattern ${index + 1} in generated code`);
          switch(index) {
            case 0:
            case 1:
            case 2:
              // Replace problematic naming patterns
              generatedCode = generatedCode.replace(pattern, '# Removed problematic naming assignment\n#');
              break;
            case 3:
              // Fix empty vector starts
              generatedCode = generatedCode.replace(pattern, '= c(');
              break;
            case 4:
              // Fix hanging assignments
              generatedCode = generatedCode.replace(pattern, '= NULL');
              break;
          }
        }
      });

      console.log('Code validation complete');

      // Show a notification that we're executing the code (and possibly installing packages)
      toast({
        title: "Executing R Code",
        description: "Running your analysis... any required packages will be automatically installed.",
        duration: 5000
      });

      // Execute the LLM-generated code on the backend
      const response = await apiService.executeRCode(
        generatedCode,
        selectedDataset || uploadedData,
        {
          tabSource: "Basic Tab",
          title: `Analysis: ${inputPrompt.length > 50 ? inputPrompt.substring(0, 50) + '...' : inputPrompt}`,
          isGenAIGenerated: true // Mark this code as generated by AI
        }
      );

      if (response.success) {
        const newResult = {
          code: generatedCode,
          output: response.data?.output || "Code executed successfully. Results shown below.",
          plot: response.data?.plot || undefined, // Use actual plot from WebR if available
          datasetSummary,
          datasetRows
        };
        setResult(newResult);
        persistDraft({ prompt: source === 'prompt' ? inputPrompt : prompt, result: newResult });
      } else {
        // Code execution failed, but we'll still show the generated code
        let errorMessage = response.error || 'An error occurred when executing the code';

        // Clean up nested "Error: Error: Error:" messages
        errorMessage = errorMessage.replace(/^(Error:\s*)+/i, 'Error: ');

        const newResult = {
          code: generatedCode,
          output: "",
          error: errorMessage,
          datasetSummary,
          datasetRows
        };
        setResult(newResult);
        persistDraft({ prompt: source === 'prompt' ? inputPrompt : prompt, result: newResult });
        toast({
          title: "Execution Error",
          description: errorMessage,
          variant: "destructive"
        });
      }
    } catch (error) {
      console.error('Error generating or executing code:', error);

      let errorMessage = error instanceof Error ? error.message : 'An unknown error occurred';
      // Clean up nested "Error: Error: Error:" messages
      errorMessage = errorMessage.replace(/^(Error:\s*)+/i, 'Error: ');

      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive"
      });
      const errorResult = {
        code: `# An error occurred while generating R code for: "${inputPrompt}"`,
        output: "",
        error: errorMessage,
        datasetSummary,
        datasetRows
      };
      setResult(errorResult);
      persistDraft({ prompt: source === 'prompt' ? inputPrompt : prompt, result: errorResult });
    } finally {
      setLoading(false);
    }
  };

  const handleDatasetSelect = async (value: string) => {
    setLoading(true);
    try {
      const result = await fetchDataset(value);

      // Update local state
      setSelectedDataset(value);

      // Create a structured object with metadata
      const uploadedDataObj = {
        name: value,
        data: result.rows,
        rows: result.rows.length,
        columns: result.rows.length > 0 ? Object.keys(result.rows[0] || {}).length : 0,
        summary: result.summary
      };

      setUploadedData(uploadedDataObj);

      // Propagate to parent component if callback exists
      if (onDatasetChange) {
        onDatasetChange(value, uploadedDataObj);
      }

      // Always create an initial result with the dataset info
      setResult({
        code: `# Dataset: ${value}`,
        output: `Dataset ${value} loaded with ${result.rows.length} rows and ${
          result.rows.length > 0 ? Object.keys(result.rows[0] || {}).length : 0
        } columns.`,
        datasetSummary: result.summary,
        datasetRows: result.rows.slice(0, 20) // Show first 20 rows
      });

      toast({
        title: "Dataset Selected",
        description: `Loaded ${value} (${result.rows.length} rows)`
      });
    } catch (err) {
      console.error(err);
      toast({
        title: "Error",
        description: "Could not load dataset",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDataUpload = (data: any) => {
    // Update local state
    setUploadedData(data);
    setSelectedDataset(null);

    // Propagate to parent component if callback exists
    if (onDatasetChange) {
      onDatasetChange(null, data);
    }
  };

  return (
    <div className="container mx-auto py-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Left sidebar */}
        <div className="md:col-span-1 space-y-4">
          <ControlPanel
            prompt={prompt}
            onPromptChange={setPrompt}
            selectedDataset={selectedDataset}
            uploadedData={uploadedData}
            handleDatasetSelect={handleDatasetSelect}
            handleDataUpload={handleDataUpload}
            onOpenSettings={onOpenSettings}
            handleSubmit={handleSubmit}
            handleGuidedSubmit={prompt => handleSubmit(prompt, 'guided')}
            loading={loading}
            demoPrompts={demoQuestions}
            datasetOptions={datasetOptions}
            onNavigateToDataTab={onNavigateToDataTab}
            selectedModel={selectedModel}
            onModelChange={handleModelChange}
            modelOptions={modelOptions}
            lastRequestCost={lastRequestCost}
          />

          <SessionPanel
            onSave={handleSaveSession}
            onLoad={handleLoadSession}
            hasResult={!!result}
          />

          <FeedbackForm />
        </div>

        {/* Main content area */}
        <div className="min-w-0 md:col-span-2 space-y-4">
          {!result ? (
            <BasicTabHeader />
          ) : (
            <CodeResultDisplay
              result={result}
              onNavigateToDataTab={onNavigateToDataTab}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default GenerateTab;
