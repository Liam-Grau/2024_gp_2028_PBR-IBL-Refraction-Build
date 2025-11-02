#version 460 core

out vec4 FragColor;

in vec2 TextCoords;

uniform sampler2D inputImage;

void main()
{
	vec4 textColor = texture(inputImage, TextCoords);
	float gray = dot(vec3(0.2126, 0.7152, 0.0722), textColor.rgb);

	FragColor = vec4(gray, gray, gray, 1.0);
}