
import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { Upload, X, FileText } from 'lucide-react';
import { readDataFile, UploadedDataset } from '@/lib/dataUpload';

interface DataUploadProps {
  onDataUploaded: (data: UploadedDataset | null) => void;
}

const DataUpload: React.FC<DataUploadProps> = ({ onDataUploaded }) => {
  const { toast } = useToast();
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const uploadInProgress = useRef(false);

  const handleDrag = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
    e.target.value = '';
  };

  const handleFile = async (file: File) => {
    if (uploadInProgress.current) return;
    uploadInProgress.current = true;
    setLoading(true);
    try {
      const data = await readDataFile(file);
      onDataUploaded(data);
      setFile(file);
      toast({
        title: 'File loaded',
        description: `${file.name}: ${data.rows.toLocaleString()} rows and ${data.columns.toLocaleString()} columns.`
      });
    } catch (error) {
      toast({
        title: 'Could not load file',
        description: error instanceof Error ? error.message : 'Please try uploading the file again.',
        variant: 'destructive'
      });
    } finally {
      uploadInProgress.current = false;
      setLoading(false);
    }
  };

  const removeFile = () => {
    setFile(null);
    onDataUploaded(null);
  };

  return (
    <Card className="w-full">
      <CardContent className="p-4">
        {!file ? (
          <div
            className={`border-2 border-dashed rounded-md p-6 text-center ${
              dragActive ? 'border-socr-blue bg-blue-50' : 'border-gray-300'
            }`}
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
          >
            <Upload className="mx-auto h-12 w-12 text-gray-400" />
            <p className="mt-2 text-sm font-medium">
              Drag and drop your data file here, or click to select
            </p>
            <p className="mt-1 text-xs text-gray-500">
              Supports CSV and TSV files (max 10MB). Export Excel files as CSV first.
            </p>
            <Button 
              variant="outline" 
              className="mt-4"
              disabled={loading}
              onClick={() => document.getElementById('file-upload')?.click()}
            >
              {loading ? 'Loading data…' : 'Select File'}
            </Button>
            <input
              id="file-upload"
              type="file"
              className="hidden"
              accept=".csv,.tsv"
              disabled={loading}
              onChange={handleFileChange}
            />
          </div>
        ) : (
          <div className="flex items-center p-2 border rounded-md bg-gray-50">
            <FileText className="h-6 w-6 text-socr-blue mr-2" />
            <span className="flex-1 truncate text-sm">{file.name}</span>
            <Button 
              variant="ghost" 
              size="sm" 
              className="text-gray-500 hover:text-red-500"
              onClick={removeFile}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default DataUpload;
