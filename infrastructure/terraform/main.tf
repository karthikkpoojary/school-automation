# ==============================================================================
# AWS Production Infrastructure Baseline (Terraform)
# Modular Monolith on ECS Fargate + RDS PostgreSQL (pgvector) + Redis + S3 + KMS
# ==============================================================================
terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}

variable "aws_region" {
  type    = string
  default = "ap-south-1" # Mumbai (India data residency)
}

variable "environment" {
  type    = string
  default = "production"
}

variable "project_name" {
  type    = string
  default = "eduops-india"
}

resource "aws_kms_key" "platform_data" {
  description             = "KMS key for RDS, S3 documents, backups and tenant secrets"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_s3_bucket" "private_documents" {
  bucket = "${var.project_name}-${var.environment}-docs"
}

resource "aws_s3_bucket_public_access_block" "private_documents" {
  bucket                  = aws_s3_bucket.private_documents.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "private_documents" {
  bucket = aws_s3_bucket.private_documents.id
  rule {
    apply_server_side_encryption_by_default {
      kms_master_key_id = aws_kms_key.platform_data.arn
      sse_algorithm     = "aws:kms"
    }
  }
}

resource "aws_s3_bucket_versioning" "private_documents" {
  bucket = aws_s3_bucket.private_documents.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_ecs_cluster" "main" {
  name = "${var.project_name}-${var.environment}"
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "backend" {
  name              = "/ecs/${var.project_name}-${var.environment}/backend"
  retention_in_days = 90
}

resource "aws_cloudwatch_log_group" "ai_services" {
  name              = "/ecs/${var.project_name}-${var.environment}/ai-services"
  retention_in_days = 90
}
