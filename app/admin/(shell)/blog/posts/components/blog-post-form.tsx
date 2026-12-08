'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, type Control } from "react-hook-form"
import * as z from "zod"
import { Button } from "@/components/ui/button"
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import { Loader2 } from "lucide-react"
import { createBlogPost, updateBlogPost, BlogPostFormData, BlogPostWithRelations } from "../actions"
import { unwrapAdminResult } from '@/lib/admin/actions/unwrap'
import { ImageUpload } from "@/app/admin/(shell)/vehicle-types/components/image-upload"
import { Badge } from "@/components/ui/badge"
import { blogSectionsSchema, getPostSections, type BlogSection } from "@/lib/blog/sections"
import { BlogSectionsEditor } from "./blog-sections-editor"
import { IMAGE_ALT_MAX } from "@/lib/blog/image-alt"

const formSchema = z.object({
  title: z.string().min(1, "Title is required"),
  slug: z.string().min(1, "Slug is required").regex(/^[a-z0-9-]+$/, "Slug must be lowercase with hyphens only"),
  excerpt: z.string().optional(),
  sections: blogSectionsSchema,
  category_id: z.string().optional(),
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  is_featured: z.boolean().default(false),
  featured_image_alt: z.string().trim().max(IMAGE_ALT_MAX, `Keep it under ${IMAGE_ALT_MAX} characters`).optional(),
})

/** A post with no body at all still opens with one empty section to fill in. */
function withFallbackSection(sections: { title: string; body: string }[]) {
  return sections.length > 0 ? sections : [{ title: "", body: "" }]
}

interface BlogPostFormProps {
  post?: BlogPostWithRelations
  categories: { id: string; name: string }[]
  tags: { id: string; name: string; slug: string }[]
}

export function BlogPostForm({ post, categories, tags }: BlogPostFormProps) {
  const router = useRouter()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(post?.featured_image_url || null)
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(
    post?.tags?.map(t => t.id) || []
  )

  const form = useForm<z.input<typeof formSchema>, unknown, z.output<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: post?.title || "",
      slug: post?.slug || "",
      excerpt: post?.excerpt || "",
      sections: post ? withFallbackSection(getPostSections(post)) : [{ title: "", body: "" }],
      category_id: post?.category_id || "",
      status: (post?.status as 'draft' | 'published' | 'archived') || 'draft',
      is_featured: post?.is_featured || false,
      featured_image_alt: post?.featured_image_alt || "",
    },
  })

  const handleImageChange = (files: File[]) => {
    if (files.length > 0) {
      const file = files[0]
      setImageFile(file)
      const reader = new FileReader()
      reader.onloadend = () => {
        setImagePreview(reader.result as string)
      }
      reader.readAsDataURL(file)
    }
  }

  const handleImageRemove = () => {
    setImageFile(null)
    setImagePreview(null)
  }

  const toggleTag = (tagId: string) => {
    setSelectedTagIds(prev =>
      prev.includes(tagId)
        ? prev.filter(id => id !== tagId)
        : [...prev, tagId]
    )
  }

  const onSubmit = async (data: z.infer<typeof formSchema>) => {
    setIsSubmitting(true)

    try {
      let imageBase64: string | null = null

      if (imageFile) {
        const reader = new FileReader()
        imageBase64 = await new Promise((resolve) => {
          reader.onloadend = () => resolve(reader.result as string)
          reader.readAsDataURL(imageFile)
        })
      }

      const formData: BlogPostFormData = {
        ...data,
        tag_ids: selectedTagIds,
        imageBase64,
        existingImage: !imageBase64 && imagePreview ? imagePreview : null,
      }

      if (post) {
        unwrapAdminResult(await updateBlogPost(post.id, formData))
        toast.success("Blog post updated successfully")
      } else {
        unwrapAdminResult(await createBlogPost(formData))
        toast.success("Blog post created successfully")
      }
      router.push("/admin/blog/posts")
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong")
    } finally {
      setIsSubmitting(false)
    }
  }

  const generateSlug = (name: string) => {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          <FormField
            control={form.control}
            name="title"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Title</FormLabel>
                <FormControl>
                  <Input
                    placeholder="Enter blog post title"
                    {...field}
                    onChange={(e) => {
                      field.onChange(e)
                      if (!post) {
                        form.setValue('slug', generateSlug(e.target.value))
                      }
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="slug"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Slug</FormLabel>
                <FormControl>
                  <Input placeholder="url-friendly-slug" {...field} />
                </FormControl>
                <FormDescription>Used in the blog URL</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="category_id"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Category</FormLabel>
                <Select
                  value={field.value || "none"}
                  onValueChange={(value) => field.onChange(value === "none" ? "" : value)}
                >
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a category" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="none">No category</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="status"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Status</FormLabel>
                <Select value={field.value} onValueChange={field.onChange}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="published">Published</SelectItem>
                    <SelectItem value="archived">Archived</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={form.control}
          name="excerpt"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Excerpt</FormLabel>
              <FormControl>
                <Textarea
                  placeholder="Brief summary of the post (displayed in cards and search results)"
                  className="resize-none"
                  rows={3}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* The editor owns only `sections`, which this form has; its control is typed on that field. */}
        <BlogSectionsEditor control={form.control as unknown as Control<{ sections: BlogSection[] }>} />

        {/* Tags */}
        <div className="space-y-2">
          <label className="text-sm font-medium">Tags</label>
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <Badge
                key={tag.id}
                variant={selectedTagIds.includes(tag.id) ? "default" : "outline"}
                className="cursor-pointer"
                onClick={() => toggleTag(tag.id)}
              >
                {tag.name}
              </Badge>
            ))}
            {tags.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No tags available. Create tags first.
              </p>
            )}
          </div>
        </div>

        {/* Featured Image */}
        <ImageUpload
          label="Featured Image"
          description="Upload a featured image for the blog post. Recommended size: 1200x630px"
          value={imagePreview ?? undefined}
          onChange={handleImageChange}
          onRemove={handleImageRemove}
          multiple={false}
          maxSize={5}
          disabled={isSubmitting}
        />

        <FormField
          control={form.control}
          name="featured_image_alt"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Image description (alt text)</FormLabel>
              <FormControl>
                <Input
                  placeholder={imagePreview ? "e.g. Chauffeur holding the car door at DXB arrivals" : "Upload an image first"}
                  maxLength={IMAGE_ALT_MAX}
                  disabled={!imagePreview || isSubmitting}
                  {...field}
                />
              </FormControl>
              <FormDescription>
                {imagePreview
                  ? "Describe what the photo shows, for screen readers and image search."
                  : "Available once an image is uploaded above."}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="is_featured"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
              <div className="space-y-0.5">
                <FormLabel className="text-base">Featured Post</FormLabel>
                <FormDescription>
                  Featured posts appear prominently on the blog page
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <div className="flex justify-end gap-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => router.push("/admin/blog/posts")}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {post ? "Update" : "Create"} Post
          </Button>
        </div>
      </form>
    </Form>
  )
}
